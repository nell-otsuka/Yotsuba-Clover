import ts from 'typescript';
import { isPureTypeExport, isPureTypeImport, lineOf, resolveRelative } from './files.mjs';
import { DOMAIN_HOOK_NAMES } from './rules.mjs';

const FS_MODULES = new Set(['node:fs', 'fs', 'node:fs/promises', 'fs/promises']);
const BROWSER_GLOBALS = new Set(['window', 'document', 'localStorage', 'sessionStorage']);
const FEATURE_PATH_RE = /^src\/features\/([^/]+)\/(.+)$/;

function featureOf(rel) {
  const match = FEATURE_PATH_RE.exec(rel);
  return match ? { name: match[1], inner: match[2] } : null;
}

function checkUiDomainImport(rel, line, node, target, push) {
  if (target?.startsWith('src/features/') || target?.startsWith('src/api/')) {
    push(rel, line, 'soc/ui-no-domain-imports', `UI primitive cannot import ${target}.`);
  }
  const named = node && ts.isImportDeclaration(node) ? node.importClause?.namedBindings : null;
  if (!named || !ts.isNamedImports(named)) return;
  for (const el of named.elements) {
    if (el.isTypeOnly) continue;
    const imported = (el.propertyName ?? el.name).text;
    if (DOMAIN_HOOK_NAMES.has(imported)) {
      push(rel, line, 'soc/ui-no-domain-imports', `UI primitive cannot import domain hook "${imported}".`);
    }
  }
}

function isReactOrUiTarget(spec, target) {
  const isReact =
    spec === 'react' || spec === 'react-dom' || spec.startsWith('react/') || spec.startsWith('react-dom/');
  if (isReact) return true;
  if (!target) return false;
  return target.startsWith('src/hooks/') || target.startsWith('src/components/') || target.startsWith('src/features/');
}

function checkCrossFeatureImport(rel, line, target, push) {
  const fromFeat = featureOf(rel);
  const toFeat = target ? featureOf(target) : null;
  if (!fromFeat || !toFeat || fromFeat.name === toFeat.name) return;
  if (toFeat.inner === 'index.ts' || toFeat.inner === 'index.tsx') return;
  push(rel, line, 'soc/no-cross-feature-internals', `Feature "${fromFeat.name}" cannot import internal file ${target} from "${toFeat.name}".`);
}

function isFrontendViewFile(rel) {
  return (
    rel === 'src/App.tsx' ||
    (rel.endsWith('.tsx') && (rel.startsWith('src/features/') || rel.startsWith('src/components/')))
  );
}

function isPureFrontendLayer(rel) {
  return rel.startsWith('src/utils/') || rel.startsWith('src/types/') || rel.startsWith('src/api/');
}

function checkFrontendRef(ref, push) {
  const { rel, line, spec, node, target } = ref;
  if (spec.startsWith('node:') || target?.startsWith('server/')) {
    push(rel, line, 'soc/no-cross-runtime-imports', `Frontend code cannot import server/Node module "${target ?? spec}".`);
  }
  if (rel.startsWith('src/components/ui/')) checkUiDomainImport(rel, line, node, target, push);
  if (rel.startsWith('src/components/') && target?.startsWith('src/features/')) {
    push(rel, line, 'soc/components-no-feature-imports', `Shared component cannot runtime-import feature file ${target}.`);
  }
  if (isFrontendViewFile(rel) && target?.startsWith('src/api/')) {
    push(rel, line, 'soc/view-no-direct-api', `TSX component/view cannot runtime-import ${target}. Move API calls to a hook.`);
  }
  checkCrossFeatureImport(rel, line, target, push);
  if (rel.startsWith('src/hooks/') && (target?.startsWith('src/components/') || target?.startsWith('src/features/'))) {
    push(rel, line, 'soc/hooks-no-ui-imports', `Hook cannot runtime-import UI layer ${target}.`);
  }
  if (isPureFrontendLayer(rel) && isReactOrUiTarget(spec, target)) {
    push(rel, line, 'soc/pure-layer-imports', `Pure layer file cannot runtime-import ${target ?? spec}.`);
  }
}

function checkServerRef(ref, push) {
  const { rel, line, spec, target } = ref;
  if (target?.startsWith('src/')) {
    push(rel, line, 'soc/no-cross-runtime-imports', `Server code cannot import frontend module ${target}.`);
  }
  if (rel.startsWith('server/routes/') && FS_MODULES.has(spec)) {
    push(rel, line, 'soc/routes-stay-thin', `Route handler cannot import "${spec}". Move filesystem access to a service or store.`);
  }
  const badRouteEdge =
    (rel.startsWith('server/store/') || rel.startsWith('server/services/')) &&
    target?.startsWith('server/routes/');
  const routeToRoute = rel.startsWith('server/routes/') && target?.startsWith('server/routes/') && target !== rel;
  const utilToHigher =
    rel.startsWith('server/utils/') &&
    (target?.startsWith('server/routes/') ||
      target?.startsWith('server/services/') ||
      target?.startsWith('server/store/'));
  if (badRouteEdge || routeToRoute || utilToHigher) {
    push(rel, line, 'soc/server-layer-boundaries', `Disallowed server layer import: ${rel} -> ${target}.`);
  }
}

function isGlobalFetchCall(node) {
  if (!ts.isCallExpression(node)) return false;
  const expr = node.expression;
  if (ts.isIdentifier(expr) && expr.text === 'fetch') return true;
  return (
    ts.isPropertyAccessExpression(expr) &&
    expr.name.text === 'fetch' &&
    ts.isIdentifier(expr.expression) &&
    (expr.expression.text === 'window' || expr.expression.text === 'globalThis')
  );
}

const NON_REF_PARENT_KINDS = new Set([
  ts.SyntaxKind.PropertyAccessExpression,
  ts.SyntaxKind.PropertyAssignment,
  ts.SyntaxKind.ShorthandPropertyAssignment,
  ts.SyntaxKind.VariableDeclaration,
  ts.SyntaxKind.Parameter,
  ts.SyntaxKind.FunctionDeclaration,
  ts.SyntaxKind.BindingElement,
]);

const TYPE_PARENT_KINDS = new Set([
  ts.SyntaxKind.TypeReference,
  ts.SyntaxKind.TypeQuery,
  ts.SyntaxKind.PropertySignature,
  ts.SyntaxKind.MethodSignature,
]);

function isFreeBrowserGlobal(node) {
  if (!ts.isIdentifier(node) || !BROWSER_GLOBALS.has(node.text)) return false;
  const parent = node.parent;
  if (!parent || TYPE_PARENT_KINDS.has(parent.kind) || ts.isTypeNode(parent)) return false;
  if (NON_REF_PARENT_KINDS.has(parent.kind) && parent.name === node) return false;
  return true;
}

function extractModuleSpec(node) {
  if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && !isPureTypeImport(node)) {
    return node.moduleSpecifier.text;
  }
  if (
    ts.isExportDeclaration(node) &&
    node.moduleSpecifier &&
    ts.isStringLiteral(node.moduleSpecifier) &&
    !isPureTypeExport(node)
  ) {
    return node.moduleSpecifier.text;
  }
  if (
    ts.isCallExpression(node) &&
    node.expression.kind === ts.SyntaxKind.ImportKeyword &&
    node.arguments.length === 1 &&
    ts.isStringLiteral(node.arguments[0])
  ) {
    return node.arguments[0].text;
  }
  return null;
}

export function checkFileBoundaries(entry, prodSet, push) {
  const { rel, sf } = entry;
  const isServer = rel.startsWith('server/');
  const isSrc = rel.startsWith('src/');

  const visit = (node) => {
    const spec = extractModuleSpec(node);
    if (spec !== null) {
      const target = resolveRelative(rel, spec, prodSet);
      const ref = { rel, line: lineOf(sf, node.getStart(sf)), spec, node, target };
      if (isSrc) checkFrontendRef(ref, push);
      else if (isServer) checkServerRef(ref, push);
    }
    if (isServer && isFreeBrowserGlobal(node)) {
      push(rel, lineOf(sf, node.getStart(sf)), 'soc/no-cross-runtime-imports', `Server code cannot reference browser global "${node.text}".`);
    }
    if (isGlobalFetchCall(node)) {
      if (isSrc && !rel.startsWith('src/api/')) {
        push(rel, lineOf(sf, node.getStart(sf)), 'soc/no-raw-fetch-outside-api', 'Use a typed client in src/api/ instead of calling fetch() directly.');
      } else if (rel.startsWith('server/routes/')) {
        push(rel, lineOf(sf, node.getStart(sf)), 'soc/routes-stay-thin', 'Route handler cannot call fetch() directly. Delegate upstream HTTP calls to a service.');
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}

function canonicalCycleKey(nodes) {
  let minIdx = 0;
  for (let i = 1; i < nodes.length; i += 1) {
    if (nodes[i] < nodes[minIdx]) minIdx = i;
  }
  const rotated = [...nodes.slice(minIdx), ...nodes.slice(0, minIdx)];
  return { key: rotated.join(' -> '), owner: rotated[0], chain: [...rotated, rotated[0]].join(' -> ') };
}

export function checkCircularDeps(prodSet, runtimeDeps, push) {
  const sortedNodes = [...prodSet].sort();
  const state = new Map();
  const stack = [];
  const reported = new Set();

  const dfs = (node) => {
    state.set(node, 1);
    stack.push(node);
    const deps = [...(runtimeDeps.get(node) ?? [])].sort();
    for (const next of deps) {
      const nextState = state.get(next) ?? 0;
      if (nextState === 0) dfs(next);
      else if (nextState === 1) {
        const cycle = canonicalCycleKey(stack.slice(stack.indexOf(next)));
        if (!reported.has(cycle.key)) {
          reported.add(cycle.key);
          push(cycle.owner, 1, 'soc/no-circular-deps', `Runtime circular dependency: ${cycle.chain}`);
        }
      }
    }
    stack.pop();
    state.set(node, 2);
  };

  for (const node of sortedNodes) {
    if ((state.get(node) ?? 0) === 0) dfs(node);
  }
}
