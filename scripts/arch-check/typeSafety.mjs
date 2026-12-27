import ts from 'typescript';
import { isPureTypeImport, lineOf } from './files.mjs';

function isInsideTypeNode(node) {
  let cur = node.parent;
  while (cur) {
    if (
      ts.isTypeNode(cur) ||
      ts.isTypeAliasDeclaration(cur) ||
      ts.isInterfaceDeclaration(cur) ||
      (ts.isHeritageClause(cur) && cur.token === ts.SyntaxKind.ImplementsKeyword) ||
      ts.isTypeQueryNode(cur)
    ) {
      return true;
    }
    if (ts.isBlock(cur) || ts.isSourceFile(cur)) return false;
    cur = cur.parent;
  }
  return false;
}

function isSkippableForValues(node) {
  return (
    ts.isImportDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isTypeNode(node) ||
    ts.isTypeQueryNode(node) ||
    (ts.isExportDeclaration(node) && node.isTypeOnly)
  );
}

function isPropertyOrKeyName(node) {
  const p = node.parent;
  if (!p) return false;
  if (ts.isPropertyAccessExpression(p) && p.name === node) return true;
  return ts.isPropertyAssignment(p) && p.name === node;
}

function collectValueIdentifiers(sf) {
  const valueIds = new Set();
  const visit = (node) => {
    if (isSkippableForValues(node)) return;
    if (ts.isIdentifier(node) && !isInsideTypeNode(node) && !isPropertyOrKeyName(node)) {
      valueIds.add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return valueIds;
}

function collectImportLocalNames(clause) {
  const names = [];
  if (clause.name) names.push(clause.name.text);
  const nb = clause.namedBindings;
  if (!nb) return names;
  if (ts.isNamespaceImport(nb)) return [...names, nb.name.text];
  for (const el of nb.elements) {
    if (!el.isTypeOnly) names.push(el.name.text);
  }
  return names;
}

function checkSilentEmptyCatch(rel, sf, node, push) {
  if (!ts.isCatchClause(node) || node.block.statements.length > 0) return;
  const raw = sf.text.slice(node.block.getStart(sf) + 1, node.block.getEnd() - 1);
  if (!raw.includes('//') && !raw.includes('/*')) {
    push(rel, lineOf(sf, node.getStart(sf)), 'ts/no-silent-empty-catch', 'Empty catch block must handle the error or contain a comment explaining why.');
  }
}

function checkSyntaxTypeRules(entry, push) {
  const { rel, sf } = entry;
  if (!rel.endsWith('.ts') && !rel.endsWith('.tsx')) return;
  const valueIds = collectValueIdentifiers(sf);

  const visit = (node) => {
    if (node.kind === ts.SyntaxKind.AnyKeyword) {
      push(rel, lineOf(sf, node.getStart(sf)), 'ts/no-explicit-any', 'Avoid explicit "any"; use a concrete type or "unknown".');
    }
    const isDoubleCast =
      ts.isAsExpression(node) &&
      ts.isAsExpression(node.expression) &&
      node.expression.type.kind === ts.SyntaxKind.UnknownKeyword;
    if (isDoubleCast) {
      push(rel, lineOf(sf, node.getStart(sf)), 'ts/no-double-cast', 'Avoid "as unknown as T" double cast.');
    }
    if (ts.isImportDeclaration(node) && !isPureTypeImport(node) && node.importClause) {
      const names = collectImportLocalNames(node.importClause);
      if (names.length > 0 && names.every((name) => !valueIds.has(name))) {
        push(rel, lineOf(sf, node.getStart(sf)), 'ts/consistent-type-imports', 'Import is only used in type positions; use "import type".');
      }
    }
    checkSilentEmptyCatch(rel, sf, node, push);
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

function isHandledPromiseCall(expr) {
  if (!ts.isCallExpression(expr) || !ts.isPropertyAccessExpression(expr.expression)) return false;
  const method = expr.expression.name.text;
  if (method === 'catch') return true;
  if (method === 'then' && expr.arguments.length >= 2) return true;
  if (method === 'finally') return isHandledPromiseCall(expr.expression.expression);
  return false;
}

function hasThenMethod(checker, type) {
  if (type.symbol?.name === 'Promise' || type.symbol?.name === 'PromiseLike') return true;
  const thenProp = type.getProperty('then');
  if (!thenProp) return false;
  const thenType = checker.getTypeOfPropertyOfType(type, 'then');
  return Boolean(thenType && thenType.getCallSignatures().length > 0);
}

function isPromiseType(checker, type) {
  if (!type) return false;
  if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Void | ts.TypeFlags.Never)) return false;
  if (type.isUnion()) return type.types.some((t) => isPromiseType(checker, t));
  return hasThenMethod(checker, type);
}

function isAlwaysPromiseType(checker, type) {
  if (!type) return false;
  if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Void | ts.TypeFlags.Never)) return false;
  if (type.isUnion()) return type.types.length > 0 && type.types.every((t) => isAlwaysPromiseType(checker, t));
  return hasThenMethod(checker, type);
}

function unwrapFloatingExpr(expr) {
  if (ts.isParenthesizedExpression(expr)) return unwrapFloatingExpr(expr.expression);
  if (!ts.isBinaryExpression(expr)) return expr;
  const kind = expr.operatorToken.kind;
  if (kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment) return null;
  const isLogical =
    kind === ts.SyntaxKind.AmpersandAmpersandToken ||
    kind === ts.SyntaxKind.BarBarToken ||
    kind === ts.SyntaxKind.QuestionQuestionToken;
  return isLogical ? unwrapFloatingExpr(expr.right) : expr;
}

function checkFloatingStmt(rel, sf, checker, node, push) {
  if (!ts.isExpressionStatement(node)) return;
  const target = unwrapFloatingExpr(node.expression);
  if (!target || ts.isAwaitExpression(target) || ts.isVoidExpression(target) || isHandledPromiseCall(target)) return;
  if (isPromiseType(checker, checker.getTypeAtLocation(target))) {
    push(rel, lineOf(sf, target.getStart(sf)), 'ts/no-floating-promises', 'Promise is not handled (use await, void, .catch(), or 2-arg .then()).');
  }
}

function checkMisusedPromise(rel, sf, checker, node, push) {
  const cond =
    ts.isIfStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node)
      ? node.expression
      : ts.isConditionalExpression(node)
        ? node.condition
        : ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken
          ? node.operand
          : null;
  if (cond && isAlwaysPromiseType(checker, checker.getTypeAtLocation(cond))) {
    push(rel, lineOf(sf, cond.getStart(sf)), 'ts/no-misused-promises', 'Promise used in boolean condition is always truthy; await it first.');
  }
  const isForEach =
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === 'forEach' &&
    node.arguments.length >= 1;
  if (!isForEach) return;
  const sigs = checker.getTypeAtLocation(node.arguments[0]).getCallSignatures();
  if (sigs.some((sig) => isPromiseType(checker, sig.getReturnType()))) {
    push(rel, lineOf(sf, node.arguments[0].getStart(sf)), 'ts/no-misused-promises', 'Async callback passed to .forEach() leaves Promises unhandled.');
  }
}

function checkProgramPromises(entryMap, ctx, push) {
  if (!ctx) return;
  for (const [full, entry] of entryMap) {
    const sf = ctx.program.getSourceFile(full);
    if (!sf) continue;
    const visit = (node) => {
      checkFloatingStmt(entry.rel, sf, ctx.checker, node, push);
      checkMisusedPromise(entry.rel, sf, ctx.checker, node, push);
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
}

export function checkTypeSafety(prodEntries, programs, push) {
  const srcMap = new Map();
  const serverMap = new Map();

  for (const entry of prodEntries) {
    checkSyntaxTypeRules(entry, push);
    if (!entry.rel.endsWith('.ts') && !entry.rel.endsWith('.tsx')) continue;
    if (entry.rel.startsWith('src/')) srcMap.set(entry.full, entry);
    else if (entry.rel.startsWith('server/')) serverMap.set(entry.full, entry);
  }

  checkProgramPromises(srcMap, programs.srcCtx, push);
  checkProgramPromises(serverMap, programs.serverCtx, push);
}
