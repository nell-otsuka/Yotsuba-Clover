import ts from 'typescript';
import { lineOf } from './files.mjs';
import { ENTRY_FILES } from './rules.mjs';

function hasModifier(node, kind) {
  return Boolean(node.modifiers?.some((m) => m.kind === kind));
}

function collectPatternNames(pattern, line, out) {
  for (const el of pattern.elements) {
    if (ts.isBindingElement(el) && ts.isIdentifier(el.name)) {
      out.push({ name: el.name.text, line });
    }
  }
}

function collectNamedReexports(st, line, out) {
  if (st.isTypeOnly || !st.exportClause || !ts.isNamedExports(st.exportClause)) return;
  for (const el of st.exportClause.elements) {
    if (!el.isTypeOnly) out.push({ name: el.name.text, line });
  }
}

function collectModifiedExports(st, line, out) {
  if (ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st)) return;
  if (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isEnumDeclaration(st)) {
    const name = hasModifier(st, ts.SyntaxKind.DefaultKeyword) ? 'default' : st.name?.text;
    if (name) out.push({ name, line });
    return;
  }
  if (!ts.isVariableStatement(st)) return;
  for (const decl of st.declarationList.declarations) {
    if (ts.isIdentifier(decl.name)) out.push({ name: decl.name.text, line });
    else if (ts.isObjectBindingPattern(decl.name) || ts.isArrayBindingPattern(decl.name)) {
      collectPatternNames(decl.name, line, out);
    }
  }
}

function getRuntimeExports(sf) {
  const exports = [];
  for (const st of sf.statements) {
    const line = lineOf(sf, st.getStart(sf));
    if (ts.isExportAssignment(st) && !st.isExportEquals) {
      exports.push({ name: 'default', line });
    } else if (ts.isExportDeclaration(st)) {
      collectNamedReexports(st, line, exports);
    } else if (hasModifier(st, ts.SyntaxKind.ExportKeyword)) {
      collectModifiedExports(st, line, exports);
    }
  }
  return exports;
}

export function checkDeadCode(entry, project, push) {
  const { rel, sf } = entry;
  if (ENTRY_FILES.has(rel) || rel.endsWith('.d.ts') || rel.startsWith('src/types/')) return;
  const importerCount = project.prodImporters.get(rel)?.size ?? 0;
  if (importerCount === 0) {
    push(rel, 1, 'dead/no-orphan-files', 'No production or script module imports this file.');
  }
  if (project.allExportsUsed.has(rel)) return;
  const used = project.usedNamedExports.get(rel);
  for (const exp of getRuntimeExports(sf)) {
    if (!used?.has(exp.name)) {
      push(
        rel,
        exp.line,
        'dead/no-unused-exports',
        `Export "${exp.name}" has zero references across src/, server/, scripts/, and tests.`
      );
    }
  }
}
