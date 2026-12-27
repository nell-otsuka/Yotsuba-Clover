import { checkCircularDeps, checkFileBoundaries } from './boundaries.mjs';
import { checkClones } from './clones.mjs';
import { checkCssFiles } from './cssCheck.mjs';
import { checkDeadCode } from './deadCode.mjs';
import { checkDesignSystem } from './designSystem.mjs';
import { applyExceptions, parseCssDirectives, parseFileDirectives } from './exceptions.mjs';
import { loadProject } from './files.mjs';
import { checkModularity } from './modularity.mjs';
import { createTypePrograms } from './program.mjs';
import { checkTypeSafety } from './typeSafety.mjs';

function byLocation(a, b) {
  return a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule);
}

function collectDirectiveResults(entries, parseFn, rawByFile, out) {
  for (const entry of entries) {
    const directives = parseFn(entry);
    const applied = applyExceptions(rawByFile.get(entry.rel) ?? [], directives);
    out.activeExceptions.push(...applied.activeExceptions);
    out.metaErrors.push(...applied.metaErrors);
    // Dogfooding: scripts/arch-check/ itself cannot hide debt in arch-baseline.json.
    if (entry.rel.startsWith('scripts/arch-check/')) {
      out.metaErrors.push(...applied.remaining);
    } else {
      out.violations.push(...applied.remaining);
    }
  }
}

export function analyzeProject(rootDir) {
  const project = loadProject(rootDir);
  const programs = createTypePrograms(rootDir, project.prodEntries);
  const rawByFile = new Map();
  const push = (file, line, rule, message) => {
    let list = rawByFile.get(file);
    if (!list) {
      list = [];
      rawByFile.set(file, list);
    }
    list.push({ file, line, rule, message });
  };

  checkClones(project.prodEntries, push);
  checkCircularDeps(project.prodSet, project.runtimeDeps, push);
  checkTypeSafety(project.prodEntries, programs, push);
  checkCssFiles(project.cssEntries, push);

  for (const entry of project.prodEntries) {
    checkDesignSystem(entry, push);
    checkFileBoundaries(entry, project.prodSet, push);
    checkModularity(entry, project, programs, push);
    checkDeadCode(entry, project, push);
  }

  const out = { violations: [], metaErrors: [], activeExceptions: [] };
  collectDirectiveResults(
    project.prodEntries,
    (entry) => parseFileDirectives(entry.rel, entry.content, entry.sf),
    rawByFile,
    out
  );
  collectDirectiveResults(
    project.cssEntries,
    (entry) => parseCssDirectives(entry.rel, entry.content),
    rawByFile,
    out
  );

  out.violations.sort(byLocation);
  out.metaErrors.sort(byLocation);
  out.activeExceptions.sort(byLocation);

  return {
    ...out,
    stats: { scannedFiles: project.prodEntries.length + project.cssEntries.length },
  };
}
