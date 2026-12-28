import path from 'node:path';
import ts from 'typescript';
import { isPureTypeExport, isPureTypeImport, lineOf } from './files.mjs';
import { ENTRY_FILES, STATEFUL_HOOK_NAMES, THRESHOLDS, TOKEN_FILES } from './rules.mjs';

function countNonTriviaLines(text) {
  let count = 0;
  let inBlock = false;
  for (const raw of text.split(/\r?\n/)) {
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
    const isTypeStmt =
      ts.isInterfaceDeclaration(st) ||
      ts.isTypeAliasDeclaration(st) ||
      (ts.isImportDeclaration(st) && isPureTypeImport(st)) ||
      (ts.isExportDeclaration(st) && isPureTypeExport(st));
    if (isTypeStmt || (isReexport && isPureTypeExport(st))) continue;
    hasRuntime = true;
  }
  return { isPureType: !hasRuntime, isBarrel: onlyReexports };
}

function isFunctionLike(node) {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node)
  );
}

function unwrapComponentFn(expr) {
  if (!expr) return null;
  if (isFunctionLike(expr)) return expr;
  if (!ts.isCallExpression(expr) || expr.arguments.length === 0) return null;
  const callee = expr.expression;
  const name = ts.isIdentifier(callee)
    ? callee.text
    : ts.isPropertyAccessExpression(callee)
      ? callee.name.text
      : '';
  if (name === 'memo' || name === 'forwardRef') return unwrapComponentFn(expr.arguments[0]);
  return null;
}

function defaultExportName(rel) {
  const base = path.posix.basename(rel, path.posix.extname(rel));
  if (/^[A-Z]/.test(base)) return base;
  return rel.endsWith('.tsx') ? 'DefaultComponent' : '<default>';
}

function hasDefaultModifier(node) {
  return Boolean(node.modifiers?.some((mod) => mod.kind === ts.SyntaxKind.DefaultKeyword));
}

function collectTopLevelFns(sf, rel) {
  const topLevel = new Map();
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st)) {
      const name = st.name?.text ?? (hasDefaultModifier(st) ? defaultExportName(rel) : '<anonymous>');
      topLevel.set(st, name);
      continue;
    }
    if (ts.isExportAssignment(st)) {
      const fn = unwrapComponentFn(st.expression);
      if (fn) topLevel.set(fn, fn.name?.text ?? defaultExportName(rel));
      continue;
    }
    if (!ts.isVariableStatement(st)) continue;
    for (const decl of st.declarationList.declarations) {
      const fn = unwrapComponentFn(decl.initializer);
      if (fn && ts.isIdentifier(decl.name)) topLevel.set(fn, decl.name.text);
    }
  }
  return topLevel;
}

function countHooks(body) {
  let count = 0;
  const visit = (node) => {
    if (isFunctionLike(node)) return;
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
  ts.forEachChild(body, visit);
  return count;
}

const BRANCHING_KINDS = new Set([
  ts.SyntaxKind.IfStatement,
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.CaseClause,
  ts.SyntaxKind.CatchClause,
  ts.SyntaxKind.ConditionalExpression,
]);

const NESTING_KINDS = new Set([
  ts.SyntaxKind.IfStatement,
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.SwitchStatement,
  ts.SyntaxKind.TryStatement,
]);

function measureComplexity(body) {
  let complexity = 1;
  const visit = (node) => {
    if (isFunctionLike(node)) return;
    if (BRANCHING_KINDS.has(node.kind)) complexity += 1;
    const isLogical =
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
        node.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken);
    if (isLogical) complexity += 1;
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(body, visit);
  return complexity;
}

function measureMaxNesting(body) {
  let maxDepth = 0;
  const visit = (node, depth, isElseIf) => {
    if (isFunctionLike(node)) return;
    const nextDepth = NESTING_KINDS.has(node.kind) && !isElseIf ? depth + 1 : depth;
    if (nextDepth > maxDepth) maxDepth = nextDepth;
    if (ts.isIfStatement(node)) {
      visit(node.expression, depth, false);
      visit(node.thenStatement, nextDepth, false);
      if (node.elseStatement) visit(node.elseStatement, nextDepth, ts.isIfStatement(node.elseStatement));
      return;
    }
    ts.forEachChild(node, (child) => visit(child, nextDepth, false));
  };
  ts.forEachChild(body, (child) => visit(child, 0, false));
  return maxDepth;
}

function countDestructuredProps(fnNode) {
  const firstParam = fnNode.parameters?.[0];
  if (!firstParam || !ts.isObjectBindingPattern(firstParam.name)) return 0;
  return firstParam.name.elements.length;
}

function buildParamMap(typeCtx) {
  const map = new Map();
  if (!typeCtx) return map;
  const visit = (node) => {
    if (isFunctionLike(node) && node.parameters.length > 0) {
      map.set(node.parameters[0].getStart(typeCtx.sf), node.parameters[0]);
    }
    ts.forEachChild(node, visit);
  };
  visit(typeCtx.sf);
  return map;
}

function countComponentProps(node, sf, typeCtx, paramMap) {
  const destructured = countDestructuredProps(node);
  const firstParam = node.parameters?.[0];
  if (!firstParam || !typeCtx) return destructured;
  const progParam = paramMap.get(firstParam.getStart(sf));
  if (!progParam) return destructured;
  const type = typeCtx.checker.getTypeAtLocation(progParam);
  if (!type || (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown))) return destructured;
  return Math.max(destructured, type.getProperties().length);
}

function getFnName(node, topLevelName) {
  if (topLevelName) return topLevelName;
  if ((ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) && node.name) {
    return ts.isIdentifier(node.name) ? node.name.text : '<computed>';
  }
  const parent = node.parent;
  if (parent && ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return parent.name.text;
  if (parent && ts.isPropertyAssignment(parent) && ts.isIdentifier(parent.name)) return parent.name.text;
  return '<anonymous>';
}

function inspectFunction(ctx, node, push) {
  if (!node.body) return;
  const { rel, sf, topLevelFns, typeCtx, paramMap } = ctx;
  const topLevelName = topLevelFns.get(node);
  const name = getFnName(node, topLevelName);
  const startLine = lineOf(sf, node.getStart(sf));
  const fnLines = lineOf(sf, node.getEnd()) - startLine + 1;
  const isComponent = rel.endsWith('.tsx') && Boolean(topLevelName) && /^[A-Z]/.test(name);
  const lineCap = isComponent ? THRESHOLDS.maxComponentLines : THRESHOLDS.maxFunctionLines;
  const compCap = isComponent ? THRESHOLDS.maxComponentComplexity : THRESHOLDS.maxComplexity;

  if (fnLines > lineCap) push(rel, startLine, 'mod/max-function-lines', `Function "${name}" has ${fnLines} lines (cap: ${lineCap}).`);
  const complexity = measureComplexity(node.body);
  if (complexity > compCap) push(rel, startLine, 'mod/max-complexity', `Function "${name}" has cyclomatic complexity ${complexity} (cap: ${compCap}).`);
  const nesting = measureMaxNesting(node.body);
  if (nesting > THRESHOLDS.maxNestingDepth) push(rel, startLine, 'mod/max-nesting-depth', `Function "${name}" has nesting depth ${nesting} (cap: ${THRESHOLDS.maxNestingDepth}).`);

  if (!isComponent) {
    if (node.parameters.length > THRESHOLDS.maxParams) {
      push(rel, startLine, 'mod/max-params', `Function "${name}" has ${node.parameters.length} parameters (cap: ${THRESHOLDS.maxParams}).`);
    }
    return;
  }
  const hooks = countHooks(node.body);
  if (hooks > THRESHOLDS.maxViewHooks) push(rel, startLine, 'mod/max-view-hooks', `Component "${name}" uses ${hooks} stateful/effect/ref hooks (cap: ${THRESHOLDS.maxViewHooks}).`);
  const propsCount = countComponentProps(node, sf, typeCtx, paramMap);
  if (propsCount > THRESHOLDS.maxComponentProps) push(rel, startLine, 'mod/max-component-props', `Component "${name}" accepts ${propsCount} props (cap: ${THRESHOLDS.maxComponentProps}).`);
}

function lineCapFor(rel) {
  if (rel.startsWith('scripts/arch-check/')) return THRESHOLDS.maxArchMjsLines;
  if (rel.startsWith('server/')) return THRESHOLDS.maxServerTsLines;
  return rel.endsWith('.tsx') ? THRESHOLDS.maxTsxLines : THRESHOLDS.maxSrcTsLines;
}

function isTinyExempt(rel, sf, isEntry) {
  if (isEntry || TOKEN_FILES.has(rel) || rel.startsWith('src/types/')) return true;
  const { isPureType, isBarrel } = isPureTypeOrBarrel(sf);
  return isPureType || isBarrel;
}

export function checkModularity(entry, project, programs, push) {
  const { rel, full, content, sf } = entry;
  const isDts = rel.endsWith('.d.ts');
  const totalLines = content.split(/\r?\n/).length;
  if (!isDts && totalLines > lineCapFor(rel)) {
    push(rel, 1, 'mod/max-file-lines', `File has ${totalLines} lines (cap: ${lineCapFor(rel)}).`);
  }

  const importerCount = project.prodImporters.get(rel)?.size ?? 0;
  if (!isTinyExempt(rel, sf, ENTRY_FILES.has(rel) || isDts) && importerCount <= 1) {
    const nonTrivia = countNonTriviaLines(content);
    if (nonTrivia < THRESHOLDS.minTinyNonTriviaLines) {
      push(rel, 1, 'mod/no-tiny-single-use-module', `Tiny module (${nonTrivia} non-trivial lines, ${importerCount} production importer(s)).`);
    }
  }

  const typeCtx = rel.endsWith('.tsx') ? programs.getCheckerFor(full) : null;
  const ctx = {
    rel,
    sf,
    topLevelFns: collectTopLevelFns(sf, rel),
    typeCtx,
    paramMap: buildParamMap(typeCtx),
  };
  const visit = (node) => {
    if (isFunctionLike(node)) inspectFunction(ctx, node, push);
    ts.forEachChild(node, visit);
  };
  visit(sf);
}
