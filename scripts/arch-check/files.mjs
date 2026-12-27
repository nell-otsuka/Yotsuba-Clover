import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { isTestFile } from './rules.mjs';

const SOURCE_EXT_RE = /\.(?:ts|tsx)$/;
const CSS_EXT_RE = /\.css$/;
const SCRIPT_EXT_RE = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/;
const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  'dist-server',
  'coverage',
  'src-tauri',
  'ui-check-out',
  '.git',
]);

function toPosix(rootDir, fullPath) {
  return path.relative(rootDir, fullPath).split(path.sep).join('/');
}

export function lineOf(sf, pos) {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

function walkFiles(dir, extRe, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, extRe, out);
    } else if (entry.isFile() && extRe.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function scriptKindFor(rel) {
  if (rel.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (rel.endsWith('.mjs') || rel.endsWith('.js')) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

export function resolveRelative(fromRel, spec, allFilesSet) {
  if (!spec.startsWith('.')) return null;
  const baseDir = path.posix.dirname(fromRel);
  const joined = path.posix.normalize(path.posix.join(baseDir, spec));
  const stripped = joined.replace(/\.(?:js|jsx|mjs|cjs)$/, '');
  const candidates = [
    joined,
    stripped,
    `${stripped}.ts`,
    `${stripped}.tsx`,
    `${stripped}.mjs`,
    `${stripped}/index.ts`,
    `${stripped}/index.tsx`,
  ];
  for (const cand of candidates) {
    if (allFilesSet.has(cand)) return cand;
  }
  return null;
}

export function isPureTypeImport(decl) {
  if (!decl.importClause) return false;
  if (decl.importClause.isTypeOnly) return true;
  if (decl.importClause.name) return false;
  const bindings = decl.importClause.namedBindings;
  if (!bindings || !ts.isNamedImports(bindings)) return false;
  return bindings.elements.length > 0 && bindings.elements.every((el) => el.isTypeOnly);
}

export function isPureTypeExport(decl) {
  if (decl.isTypeOnly) return true;
  const clause = decl.exportClause;
  if (!clause || !ts.isNamedExports(clause)) return false;
  return clause.elements.length > 0 && clause.elements.every((el) => el.isTypeOnly);
}

function parseEntry(rootDir, full) {
  const rel = toPosix(rootDir, full);
  const content = fs.readFileSync(full, 'utf8');
  const sf = ts.createSourceFile(rel, content, ts.ScriptTarget.Latest, true, scriptKindFor(rel));
  return { rel, full, content, sf };
}

function scanImportNode(rel, node, isProd, ctx) {
  const target = resolveRelative(rel, node.moduleSpecifier.text, ctx.prodSet);
  if (!target) return;
  if (isProd) ctx.recordImporter(target, rel, !isPureTypeImport(node));
  const clause = node.importClause;
  if (!clause) return;
  if (clause.name) ctx.recordNamedExport(target, 'default');
  const bindings = clause.namedBindings;
  if (!bindings) return;
  if (ts.isNamespaceImport(bindings)) {
    ctx.allExportsUsed.add(target);
    return;
  }
  if (!ts.isNamedImports(bindings)) return;
  for (const el of bindings.elements) {
    ctx.recordNamedExport(target, (el.propertyName ?? el.name).text);
  }
}

function scanExportNode(rel, node, isProd, ctx) {
  const target = resolveRelative(rel, node.moduleSpecifier.text, ctx.prodSet);
  if (!target) return;
  if (isProd) ctx.recordImporter(target, rel, !isPureTypeExport(node));
  if (!node.exportClause) {
    ctx.allExportsUsed.add(target);
    return;
  }
  if (!ts.isNamedExports(node.exportClause)) return;
  for (const el of node.exportClause.elements) {
    ctx.recordNamedExport(target, (el.propertyName ?? el.name).text);
  }
}

function createGraph(prodSet) {
  const prodImporters = new Map();
  const runtimeDeps = new Map();
  const usedNamedExports = new Map();
  const allExportsUsed = new Set();

  const recordImporter = (target, fromRel, isRuntime) => {
    if (!target || target === fromRel) return;
    if (!prodImporters.has(target)) prodImporters.set(target, new Set());
    prodImporters.get(target).add(fromRel);
    if (!isRuntime) return;
    if (!runtimeDeps.has(fromRel)) runtimeDeps.set(fromRel, new Set());
    runtimeDeps.get(fromRel).add(target);
  };

  const recordNamedExport = (target, name) => {
    if (!target) return;
    if (!usedNamedExports.has(target)) usedNamedExports.set(target, new Set());
    usedNamedExports.get(target).add(name);
  };

  const ctx = { prodSet, recordImporter, recordNamedExport, allExportsUsed };

  const scanFileRefs = (rel, sf, isProd) => {
    const visit = (node) => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        scanImportNode(rel, node, isProd, ctx);
      } else if (
        ts.isExportDeclaration(node) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        scanExportNode(rel, node, isProd, ctx);
      } else if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length === 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        const target = resolveRelative(rel, node.arguments[0].text, prodSet);
        if (target) {
          if (isProd) recordImporter(target, rel, true);
          allExportsUsed.add(target);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  };

  return { prodImporters, runtimeDeps, usedNamedExports, allExportsUsed, scanFileRefs };
}

export function loadProject(rootDir) {
  const srcFull = walkFiles(path.join(rootDir, 'src'), SOURCE_EXT_RE);
  const serverFull = walkFiles(path.join(rootDir, 'server'), SOURCE_EXT_RE);
  const archFull = walkFiles(path.join(rootDir, 'scripts', 'arch-check'), SCRIPT_EXT_RE);
  const otherScriptsFull = walkFiles(path.join(rootDir, 'scripts'), SCRIPT_EXT_RE).filter(
    (full) => !toPosix(rootDir, full).startsWith('scripts/arch-check/')
  );
  const viteConfig = path.join(rootDir, 'vite.config.ts');
  if (fs.existsSync(viteConfig)) otherScriptsFull.push(viteConfig);

  const prodEntries = [];
  const testEntries = [];
  for (const full of [...srcFull, ...serverFull, ...archFull]) {
    const parsed = parseEntry(rootDir, full);
    if (isTestFile(parsed.rel)) testEntries.push(parsed);
    else prodEntries.push(parsed);
  }
  const scriptEntries = otherScriptsFull.map((full) => parseEntry(rootDir, full));
  const cssEntries = walkFiles(path.join(rootDir, 'src'), CSS_EXT_RE).map((full) => ({
    rel: toPosix(rootDir, full),
    full,
    content: fs.readFileSync(full, 'utf8'),
  }));
  const prodSet = new Set(prodEntries.map((item) => item.rel));
  const graph = createGraph(prodSet);

  for (const item of prodEntries) graph.scanFileRefs(item.rel, item.sf, true);
  for (const item of testEntries) graph.scanFileRefs(item.rel, item.sf, false);
  for (const item of scriptEntries) graph.scanFileRefs(item.rel, item.sf, true);

  return {
    prodEntries,
    cssEntries,
    prodSet,
    prodImporters: graph.prodImporters,
    runtimeDeps: graph.runtimeDeps,
    usedNamedExports: graph.usedNamedExports,
    allExportsUsed: graph.allExportsUsed,
  };
}
