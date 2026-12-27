import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { applyExceptions, parseFileDirectives } from './exceptions.mjs';
import {
  BACKDROP_BLUR_RE,
  DOMAIN_HOOK_NAMES,
  ENTRY_FILES,
  HARDCODED_SURFACE_HEX_RE,
  INVENTED_SELECTION_RE,
  isTestFile,
  RAW_OVERLAY_BG_RE,
  STATEFUL_HOOK_NAMES,
  THRESHOLDS,
  TOKEN_FILES,
} from './rules.mjs';

const SOURCE_EXT_RE = /\.(?:ts|tsx)$/;
const SCRIPT_EXT_RE = /\.(?:ts|tsx|js|jsx|mjs|cjs)$/;
const IGNORED_DIRS = new Set(['node_modules', 'dist', 'dist-server', 'coverage', 'src-tauri', 'ui-check-out', '.git']);
const FS_MODULES = new Set(['node:fs', 'fs', 'node:fs/promises', 'fs/promises']);

function toPosix(rootDir, fullPath) {
  return path.relative(rootDir, fullPath).split(path.sep).join('/');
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

function lineOf(sf, pos) {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

function resolveRelative(fromRel, spec, allFilesSet) {
  if (!spec.startsWith('.')) return null;
  const baseDir = path.posix.dirname(fromRel);
  const joined = path.posix.normalize(path.posix.join(baseDir, spec));
  const stripped = joined.replace(/\.(?:js|jsx|mjs|cjs)$/, '');
  const candidates = [
    joined,
    stripped,
    `${stripped}.ts`,
    `${stripped}.tsx`,
    `${stripped}/index.ts`,
    `${stripped}/index.tsx`,
  ];
  for (const cand of candidates) {
    if (allFilesSet.has(cand)) return cand;
  }
  return null;
}

function isPureTypeImport(decl) {
  if (!decl.importClause) return false;
  if (decl.importClause.isTypeOnly) return true;
  if (decl.importClause.name) return false;
  const bindings = decl.importClause.namedBindings;
  if (!bindings || !ts.isNamedImports(bindings)) return false;
  return bindings.elements.length > 0 && bindings.elements.every((el) => el.isTypeOnly);
}

function isPureTypeExport(decl) {
  if (decl.isTypeOnly) return true;
  const clause = decl.exportClause;
  if (!clause || !ts.isNamedExports(clause)) return false;
  return clause.elements.length > 0 && clause.elements.every((el) => el.isTypeOnly);
}

function isDesignSystemExempt(rel) {
  return (
    rel.startsWith('src/components/ui/') ||
    rel.startsWith('src/utils/theme') ||
    rel.startsWith('src/utils/chatColor')
  );
}

function isOverlayExempt(rel) {
  return isDesignSystemExempt(rel) || rel === 'src/components/modals/ModalShell.tsx';
}

function countNonTriviaLines(text) {
  const lines = text.split(/\r?\n/);
  let count = 0;
  let inBlock = false;
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (inBlock) {
      if (trimmed.includes('*/')) inBlock = false;
      continue;
    }
    if (trimmed.startsWith('//')) continue;
    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) inBlock = true;
      continue;
    }
    count += 1;
  }
  return count;
}

function isPureTypeOrBarrel(sf) {
  let hasRuntime = false;
  let onlyReexports = sf.statements.length > 0;
  for (const st of sf.statements) {
    const isReexport = ts.isExportDeclaration(st) && Boolean(st.moduleSpecifier);
    if (!isReexport) onlyReexports = false;
    if (
      ts.isInterfaceDeclaration(st) ||
      ts.isTypeAliasDeclaration(st) ||
      (ts.isImportDeclaration(st) && isPureTypeImport(st)) ||
      (ts.isExportDeclaration(st) && isPureTypeExport(st))
    ) {
      continue;
    }
    if (isReexport && isPureTypeExport(st)) continue;
    hasRuntime = true;
  }
  return { isPureType: !hasRuntime, isBarrel: onlyReexports };
}

function collectCloneLines(content) {
  const rawLines = content.split(/\r?\n/);
  const result = [];
  let inBlock = false;
  for (let i = 0; i < rawLines.length; i += 1) {
    const trimmed = rawLines[i].trim();
    if (!trimmed) continue;
    if (inBlock) {
      if (trimmed.includes('*/')) inBlock = false;
      continue;
    }
    if (trimmed.startsWith('//')) continue;
    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) inBlock = true;
      continue;
    }
    if (/^(?:import|export\s+type)\b/.test(trimmed)) continue;
    const normalized = trimmed.replace(/\s+/g, ' ');
    if (normalized.length < 4 || !/[\p{L}\p{N}]/u.test(normalized)) continue;
    result.push({ line: i + 1, text: normalized });
  }
  return result;
}

function detectClones(parsedProd) {
  const minLines = THRESHOLDS.minCloneLines;
  const buckets = new Map();

  for (const item of parsedProd) {
    const lines = collectCloneLines(item.content);
    item.cloneLines = lines;
    if (lines.length < minLines) continue;
    for (let i = 0; i <= lines.length - minLines; i += 1) {
      const slice = lines.slice(i, i + minLines).map((l) => l.text).join('\n');
      const hash = crypto.createHash('sha1').update(slice).digest('hex');
      if (!buckets.has(hash)) buckets.set(hash, []);
      buckets.get(hash).push({ file: item.rel, idx: i, line: lines[i].line });
    }
  }

  const emitted = [];
  const covered = new Map(); // file -> Set of clone line indices already reported
  const sortedHashes = [...buckets.entries()]
    .filter(([, hits]) => new Set(hits.map((h) => h.file)).size >= 2)
    .sort(([, a], [, b]) => {
      if (a[0].file !== b[0].file) return a[0].file.localeCompare(b[0].file);
      return a[0].idx - b[0].idx;
    });

  for (const [, hits] of sortedHashes) {
    const firstByFile = new Map();
    for (const hit of hits) {
      if (!firstByFile.has(hit.file)) firstByFile.set(hit.file, hit);
    }
    const ordered = [...firstByFile.values()].sort(
      (a, b) => a.file.localeCompare(b.file) || a.idx - b.idx
    );
    const origin = ordered[0];
    for (let k = 1; k < ordered.length; k += 1) {
      const dup = ordered[k];
      let seen = covered.get(dup.file);
      if (!seen) {
        seen = new Set();
        covered.set(dup.file, seen);
      }
      if (seen.has(dup.idx)) continue;
      for (let j = dup.idx; j < dup.idx + minLines; j += 1) seen.add(j);
      emitted.push({
        file: dup.file,
        line: dup.line,
        rule: 'dup/no-copy-paste-blocks',
        message: `Duplicated ${minLines}+ line block also found at ${origin.file}:${origin.line}.`,
      });
    }
  }
  return emitted;
}

function getRuntimeExports(sf) {
  const exports = [];
  const hasExportModifier = (node) =>
    Boolean(node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
  const hasDefaultModifier = (node) =>
    Boolean(node.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword));

  for (const st of sf.statements) {
    if (ts.isExportAssignment(st) && !st.isExportEquals) {
      exports.push({ name: 'default', line: lineOf(sf, st.getStart(sf)) });
    } else if (ts.isExportDeclaration(st) && st.exportClause && ts.isNamedExports(st.exportClause)) {
      if (st.isTypeOnly) continue;
      for (const el of st.exportClause.elements) {
        if (el.isTypeOnly) continue;
        exports.push({ name: el.name.text, line: lineOf(sf, el.getStart(sf)) });
      }
    } else if (hasExportModifier(st)) {
      if (
        ts.isInterfaceDeclaration(st) ||
        ts.isTypeAliasDeclaration(st)
      ) {
        continue;
      }
      if (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isEnumDeclaration(st)) {
        const name = hasDefaultModifier(st) ? 'default' : st.name?.text;
        if (name) exports.push({ name, line: lineOf(sf, st.getStart(sf)) });
      } else if (ts.isVariableStatement(st)) {
        for (const decl of st.declarationList.declarations) {
          if (ts.isIdentifier(decl.name)) {
            exports.push({ name: decl.name.text, line: lineOf(sf, decl.getStart(sf)) });
          } else if (ts.isObjectBindingPattern(decl.name) || ts.isArrayBindingPattern(decl.name)) {
            for (const el of decl.name.elements) {
              if (ts.isBindingElement(el) && ts.isIdentifier(el.name)) {
                exports.push({ name: el.name.text, line: lineOf(sf, el.getStart(sf)) });
              }
            }
          }
        }
      }
    }
  }
  return exports;
}

function countComponentHooks(fnBody) {
  let count = 0;
  const visit = (node) => {
    if (
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node)
    ) {
      return;
    }
    if (ts.isCallExpression(node)) {
      const expr = node.expression;
      const hookName = ts.isIdentifier(expr)
        ? expr.text
        : ts.isPropertyAccessExpression(expr)
          ? expr.name.text
          : '';
      if (STATEFUL_HOOK_NAMES.has(hookName)) count += 1;
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(fnBody, visit);
  return count;
}

export function analyzeProject(rootDir) {
  const srcDir = path.join(rootDir, 'src');
  const serverDir = path.join(rootDir, 'server');
  const scriptsDir = path.join(rootDir, 'scripts');

  const allTsFull = [...walkFiles(srcDir, SOURCE_EXT_RE), ...walkFiles(serverDir, SOURCE_EXT_RE)];
  const prodFull = [];
  const testFull = [];
  for (const full of allTsFull) {
    const rel = toPosix(rootDir, full);
    if (isTestFile(rel)) testFull.push(full);
    else prodFull.push(full);
  }

  const scriptFull = walkFiles(scriptsDir, SCRIPT_EXT_RE).filter((full) => {
    const rel = toPosix(rootDir, full);
    return !rel.startsWith('scripts/arch-check/');
  });
  const viteConfig = path.join(rootDir, 'vite.config.ts');
  if (fs.existsSync(viteConfig)) scriptFull.push(viteConfig);

  const prodSet = new Set(prodFull.map((f) => toPosix(rootDir, f)));
  const prodImporters = new Map();
  const usedNamedExports = new Map();
  const allExportsUsed = new Set();

  const recordImporter = (target, fromRel) => {
    if (!target || target === fromRel) return;
    if (!prodImporters.has(target)) prodImporters.set(target, new Set());
    prodImporters.get(target).add(fromRel);
  };
  const recordNamedExport = (target, name) => {
    if (!target) return;
    if (!usedNamedExports.has(target)) usedNamedExports.set(target, new Set());
    usedNamedExports.get(target).add(name);
  };

  const scanRefs = (rel, sf, countAsProdImporter) => {
    const visit = (node) => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const spec = node.moduleSpecifier.text;
        const target = resolveRelative(rel, spec, prodSet);
        if (target) {
          if (countAsProdImporter) recordImporter(target, rel);
          const clause = node.importClause;
          if (clause) {
            if (clause.name) recordNamedExport(target, 'default');
            if (clause.namedBindings) {
              if (ts.isNamespaceImport(clause.namedBindings)) {
                allExportsUsed.add(target);
              } else if (ts.isNamedImports(clause.namedBindings)) {
                for (const el of clause.namedBindings.elements) {
                  recordNamedExport(target, (el.propertyName ?? el.name).text);
                }
              }
            }
          }
        }
      } else if (
        ts.isExportDeclaration(node) &&
        node.moduleSpecifier &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        const target = resolveRelative(rel, node.moduleSpecifier.text, prodSet);
        if (target) {
          if (countAsProdImporter) recordImporter(target, rel);
          if (!node.exportClause) {
            allExportsUsed.add(target);
          } else if (ts.isNamedExports(node.exportClause)) {
            for (const el of node.exportClause.elements) {
              recordNamedExport(target, (el.propertyName ?? el.name).text);
            }
          }
        }
      } else if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length === 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        const target = resolveRelative(rel, node.arguments[0].text, prodSet);
        if (target) {
          if (countAsProdImporter) recordImporter(target, rel);
          allExportsUsed.add(target);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  };

  const parsedProd = prodFull.map((full) => {
    const rel = toPosix(rootDir, full);
    const content = fs.readFileSync(full, 'utf8');
    const sf = ts.createSourceFile(
      rel,
      content,
      ts.ScriptTarget.Latest,
      true,
      rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    );
    return { rel, content, sf, cloneLines: [] };
  });

  for (const item of parsedProd) scanRefs(item.rel, item.sf, true);
  for (const full of testFull) {
    const rel = toPosix(rootDir, full);
    const content = fs.readFileSync(full, 'utf8');
    const sf = ts.createSourceFile(
      rel,
      content,
      ts.ScriptTarget.Latest,
      true,
      rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    );
    scanRefs(rel, sf, false);
  }
  for (const full of scriptFull) {
    const rel = toPosix(rootDir, full);
    const content = fs.readFileSync(full, 'utf8');
    const sf = ts.createSourceFile(
      rel,
      content,
      ts.ScriptTarget.Latest,
      true,
      rel.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    );
    scanRefs(rel, sf, true);
  }

  const rawViolationsByFile = new Map();
  const pushViolation = (file, line, rule, message) => {
    if (!rawViolationsByFile.has(file)) rawViolationsByFile.set(file, []);
    rawViolationsByFile.get(file).push({ file, line, rule, message });
  };

  const cloneViolations = detectClones(parsedProd);
  for (const v of cloneViolations) {
    pushViolation(v.file, v.line, v.rule, v.message);
  }

  for (const { rel, content, sf } of parsedProd) {
    const totalLines = content.split(/\r?\n/).length;
    const isDts = rel.endsWith('.d.ts');
    const isEntry = ENTRY_FILES.has(rel) || isDts;

    // Modularity: max file lines
    if (!isDts) {
      const cap = rel.startsWith('server/')
        ? THRESHOLDS.maxServerTsLines
        : rel.endsWith('.tsx')
          ? THRESHOLDS.maxTsxLines
          : THRESHOLDS.maxSrcTsLines;
      if (totalLines > cap) {
        pushViolation(rel, 1, 'mod/max-file-lines', `File has ${totalLines} lines (cap: ${cap}).`);
      }
    }

    // Modularity: tiny single-use module
    const importerCount = prodImporters.get(rel)?.size ?? 0;
    const { isPureType, isBarrel } = isPureTypeOrBarrel(sf);
    if (
      !isEntry &&
      !TOKEN_FILES.has(rel) &&
      !rel.startsWith('src/types/') &&
      !isPureType &&
      !isBarrel &&
      importerCount <= 1
    ) {
      const nonTrivia = countNonTriviaLines(content);
      if (nonTrivia < THRESHOLDS.minTinyNonTriviaLines) {
        pushViolation(
          rel,
          1,
          'mod/no-tiny-single-use-module',
          `Tiny module (${nonTrivia} non-trivial lines, ${importerCount} production importer(s)). Inline or merge with its caller.`
        );
      }
    }

    // Dead code: orphan files
    if (!isEntry && !rel.startsWith('src/types/') && importerCount === 0) {
      pushViolation(
        rel,
        1,
        'dead/no-orphan-files',
        'No production or script module imports this file.'
      );
    }

    // Dead code: unused runtime exports
    if (!isEntry && !rel.startsWith('src/types/') && !allExportsUsed.has(rel)) {
      const used = usedNamedExports.get(rel);
      for (const exp of getRuntimeExports(sf)) {
        if (!used?.has(exp.name)) {
          pushViolation(
            rel,
            exp.line,
            'dead/no-unused-exports',
            `Export "${exp.name}" has zero references across src/, server/, scripts/, and tests.`
          );
        }
      }
    }

    // Top-level component hook count
    if (rel.endsWith('.tsx')) {
      for (const st of sf.statements) {
        if (ts.isFunctionDeclaration(st) && st.body && st.name && /^[A-Z]/.test(st.name.text)) {
          const hooks = countComponentHooks(st.body);
          if (hooks > THRESHOLDS.maxViewHooks) {
            pushViolation(
              rel,
              lineOf(sf, st.getStart(sf)),
              'mod/max-view-hooks',
              `Component "${st.name.text}" uses ${hooks} stateful/effect hooks (cap: ${THRESHOLDS.maxViewHooks}).`
            );
          }
        } else if (ts.isVariableStatement(st)) {
          for (const decl of st.declarationList.declarations) {
            if (
              ts.isIdentifier(decl.name) &&
              /^[A-Z]/.test(decl.name.text) &&
              decl.initializer &&
              (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer)) &&
              decl.initializer.body
            ) {
              const hooks = countComponentHooks(decl.initializer.body);
              if (hooks > THRESHOLDS.maxViewHooks) {
                pushViolation(
                  rel,
                  lineOf(sf, decl.getStart(sf)),
                  'mod/max-view-hooks',
                  `Component "${decl.name.text}" uses ${hooks} stateful/effect hooks (cap: ${THRESHOLDS.maxViewHooks}).`
                );
              }
            }
          }
        }
      }
    }

    // AST pass for imports, design-system literals, raw tags, and fetch() calls
    const checkStringText = (text, pos) => {
      if (!isDesignSystemExempt(rel)) {
        if (HARDCODED_SURFACE_HEX_RE.test(text)) {
          pushViolation(
            rel,
            lineOf(sf, pos),
            'ds/no-hardcoded-surface-hex',
            'Hardcoded dark surface hex color outside src/components/ui/.'
          );
        }
        if (INVENTED_SELECTION_RE.test(text)) {
          pushViolation(
            rel,
            lineOf(sf, pos),
            'ds/no-invented-selection-styles',
            'Use bg-accent text-accent-fg for selected states; avoid accent borders or grey active pills.'
          );
        }
      }
      if (!isOverlayExempt(rel) && RAW_OVERLAY_BG_RE.test(text) && BACKDROP_BLUR_RE.test(text)) {
        pushViolation(
          rel,
          lineOf(sf, pos),
          'ds/no-raw-overlay-backdrop',
          'Ad-hoc modal backdrop classes outside overlay primitives (use OVERLAY_BACKDROP_CLASS).'
        );
      }
    };

    const visitAst = (node) => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        if (!isPureTypeImport(node)) {
          const spec = node.moduleSpecifier.text;
          const target = resolveRelative(rel, spec, prodSet);
          const line = lineOf(sf, node.getStart(sf));

          if (rel.startsWith('src/components/ui/')) {
            if (target?.startsWith('src/features/') || target?.startsWith('src/api/')) {
              pushViolation(rel, line, 'soc/ui-no-domain-imports', `UI primitive cannot import ${target}.`);
            }
            const named = node.importClause?.namedBindings;
            if (named && ts.isNamedImports(named)) {
              for (const el of named.elements) {
                if (el.isTypeOnly) continue;
                const imported = (el.propertyName ?? el.name).text;
                if (DOMAIN_HOOK_NAMES.has(imported)) {
                  pushViolation(
                    rel,
                    line,
                    'soc/ui-no-domain-imports',
                    `UI primitive cannot import domain hook "${imported}".`
                  );
                }
              }
            }
          }

          if (
            rel.endsWith('.tsx') &&
            (rel.startsWith('src/features/') || rel.startsWith('src/components/')) &&
            target?.startsWith('src/api/')
          ) {
            pushViolation(
              rel,
              line,
              'soc/view-no-direct-api',
              `TSX component/view cannot runtime-import ${target}. Move API calls to a hook.`
            );
          }

          if (
            rel.startsWith('src/hooks/') &&
            (target?.startsWith('src/components/') || target?.startsWith('src/features/'))
          ) {
            pushViolation(
              rel,
              line,
              'soc/hooks-no-ui-imports',
              `Hook cannot runtime-import UI layer ${target}.`
            );
          }

          if (
            rel.startsWith('src/utils/') ||
            rel.startsWith('src/types/') ||
            rel.startsWith('src/api/')
          ) {
            if (
              spec === 'react' ||
              spec === 'react-dom' ||
              spec.startsWith('react/') ||
              spec.startsWith('react-dom/') ||
              target?.startsWith('src/hooks/') ||
              target?.startsWith('src/components/') ||
              target?.startsWith('src/features/')
            ) {
              pushViolation(
                rel,
                line,
                'soc/pure-layer-imports',
                `Pure layer file cannot runtime-import ${target ?? spec}.`
              );
            }
          }

          if (rel.startsWith('server/routes/') && FS_MODULES.has(spec)) {
            pushViolation(
              rel,
              line,
              'soc/routes-stay-thin',
              `Route handler cannot import "${spec}". Move filesystem access to a service or store.`
            );
          }

          if (rel.startsWith('server/store/') && target?.startsWith('server/routes/')) {
            pushViolation(
              rel,
              line,
              'soc/server-layer-boundaries',
              `Server store cannot import route ${target}.`
            );
          }

          if (
            rel.startsWith('server/utils/') &&
            (target?.startsWith('server/routes/') ||
              target?.startsWith('server/services/') ||
              target?.startsWith('server/store/'))
          ) {
            pushViolation(
              rel,
              line,
              'soc/server-layer-boundaries',
              `Server util cannot import ${target}.`
            );
          }
        }
      }

      if (ts.isCallExpression(node)) {
        const expr = node.expression;
        const isFetchCall =
          (ts.isIdentifier(expr) && expr.text === 'fetch') ||
          (ts.isPropertyAccessExpression(expr) &&
            expr.name.text === 'fetch' &&
            ts.isIdentifier(expr.expression) &&
            (expr.expression.text === 'window' || expr.expression.text === 'globalThis'));
        if (isFetchCall) {
          if (rel.startsWith('src/') && !rel.startsWith('src/api/')) {
            pushViolation(
              rel,
              lineOf(sf, node.getStart(sf)),
              'soc/no-raw-fetch-outside-api',
              'Use a typed client in src/api/ instead of calling fetch() directly.'
            );
          } else if (rel.startsWith('server/routes/')) {
            pushViolation(
              rel,
              lineOf(sf, node.getStart(sf)),
              'soc/routes-stay-thin',
              'Route handler cannot call fetch() directly. Delegate upstream HTTP calls to a service.'
            );
          }
        }
      }

      if (
        rel.endsWith('.tsx') &&
        !isOverlayExempt(rel) &&
        (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
        ts.isIdentifier(node.tagName) &&
        (node.tagName.text === 'select' || node.tagName.text === 'dialog')
      ) {
        pushViolation(
          rel,
          lineOf(sf, node.getStart(sf)),
          'ds/no-raw-select-or-dialog',
          `Native <${node.tagName.text}> tag found. Use shared UI overlay/select primitives.`
        );
      }

      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        checkStringText(node.text, node.getStart(sf));
      } else if (ts.isTemplateExpression(node)) {
        const combined = [node.head.text, ...node.templateSpans.map((sp) => sp.literal.text)].join(' ');
        checkStringText(combined, node.getStart(sf));
      }

      ts.forEachChild(node, visitAst);
    };

    visitAst(sf);
  }

  // Apply directives / exceptions per file
  const violations = [];
  const metaErrors = [];
  const activeExceptions = [];

  for (const { rel, content } of parsedProd) {
    const directives = parseFileDirectives(rel, content);
    const fileViolations = rawViolationsByFile.get(rel) ?? [];
    const applied = applyExceptions(fileViolations, directives);
    violations.push(...applied.remaining);
    metaErrors.push(...applied.metaErrors);
    activeExceptions.push(...applied.activeExceptions);
  }

  violations.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule));
  metaErrors.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule));
  activeExceptions.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule));

  return {
    violations,
    metaErrors,
    activeExceptions,
    stats: { scannedFiles: parsedProd.length },
  };
}
