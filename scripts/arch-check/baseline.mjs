import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { RULES } from './rules.mjs';

export const BASELINE_FILENAME = 'arch-baseline.json';

function trackedRuleIds() {
  return Object.keys(RULES)
    .filter((rule) => !rule.startsWith('meta/'))
    .sort();
}

function buildCounts(violations) {
  const counts = {};
  for (const v of violations) {
    if (!counts[v.file]) counts[v.file] = {};
    counts[v.file][v.rule] = (counts[v.file][v.rule] ?? 0) + 1;
  }
  const sorted = {};
  for (const file of Object.keys(counts).sort()) {
    const byRule = {};
    for (const rule of Object.keys(counts[file]).sort()) {
      byRule[rule] = counts[file][rule];
    }
    sorted[file] = byRule;
  }
  return sorted;
}

function sumCounts(counts) {
  let total = 0;
  for (const byRule of Object.values(counts)) {
    for (const value of Object.values(byRule)) total += value;
  }
  return total;
}

function parseBaselineRaw(raw, label) {
  if (!raw || typeof raw !== 'object') {
    throw new Error(`Invalid ${label}: expected JSON object`);
  }
  if (raw.version !== 1 && raw.version !== 2) {
    throw new Error(`Invalid ${label}: expected version 1 or 2`);
  }
  if (typeof raw.counts !== 'object' || raw.counts === null) {
    throw new Error(`Invalid ${label}: expected counts object`);
  }
  if (raw.version === 2 && !Array.isArray(raw.rules)) {
    throw new Error(`Invalid ${label}: version 2 requires a rules array`);
  }
  return raw;
}

function loadBaseline(rootDir) {
  const filePath = path.join(rootDir, BASELINE_FILENAME);
  if (!fs.existsSync(filePath)) return null;
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  return parseBaselineRaw(raw, BASELINE_FILENAME).counts;
}

function readBaselineObject(rootDir) {
  const filePath = path.join(rootDir, BASELINE_FILENAME);
  if (!fs.existsSync(filePath)) return null;
  return parseBaselineRaw(JSON.parse(fs.readFileSync(filePath, 'utf8')), BASELINE_FILENAME);
}

function writeBaseline(rootDir, counts) {
  const filePath = path.join(rootDir, BASELINE_FILENAME);
  const total = sumCounts(counts);
  if (total === 0) {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    return { deleted: true, total: 0 };
  }
  const payload = { version: 2, rules: trackedRuleIds(), counts };
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return { deleted: false, total };
}

function summarizeCounts(counts) {
  const byRule = {};
  const byCategory = {};
  for (const byRuleMap of Object.values(counts)) {
    for (const [rule, count] of Object.entries(byRuleMap)) {
      byRule[rule] = (byRule[rule] ?? 0) + count;
      const cat = RULES[rule]?.category ?? 'other';
      byCategory[cat] = (byCategory[cat] ?? 0) + count;
    }
  }
  return { byRule, byCategory };
}

export function compareWithBaseline(rootDir, violations) {
  const actual = buildCounts(violations);
  const baseline = loadBaseline(rootDir);
  const hasBaseline = baseline !== null;
  const totalActual = sumCounts(actual);
  const totalBaseline = baseline ? sumCounts(baseline) : 0;
  const added = [];
  const stale = [];

  if (!hasBaseline) {
    for (const [file, byRule] of Object.entries(actual)) {
      for (const [rule, count] of Object.entries(byRule)) {
        added.push({ file, rule, actual: count, baseline: 0, delta: count });
      }
    }
  } else {
    const allFiles = new Set([...Object.keys(actual), ...Object.keys(baseline)]);
    for (const file of [...allFiles].sort()) {
      const actRules = actual[file] ?? {};
      const baseRules = baseline[file] ?? {};
      const allRules = new Set([...Object.keys(actRules), ...Object.keys(baseRules)]);
      for (const rule of [...allRules].sort()) {
        const a = actRules[rule] ?? 0;
        const b = baseRules[rule] ?? 0;
        if (a > b) added.push({ file, rule, actual: a, baseline: b, delta: a - b });
        else if (a < b) stale.push({ file, rule, actual: a, baseline: b, delta: a - b });
      }
    }
  }

  const { byRule, byCategory } = summarizeCounts(actual);
  return { hasBaseline, totalActual, totalBaseline, added, stale, byRule, byCategory, actual };
}

export function compareBaselineObjects(baseRaw, headRaw, baseHasArchCheck = false) {
  if (!headRaw) return [];
  const errors = [];
  if (!baseRaw) {
    if (baseHasArchCheck) {
      errors.push({
        file: BASELINE_FILENAME,
        line: 1,
        rule: 'meta/no-baseline-increase',
        message: 'Cannot recreate arch-baseline.json after the repository reached zero-debt mode.',
      });
    }
    return errors;
  }
  if (baseRaw.version === 2 && headRaw.version !== 2) {
    return [
      {
        file: BASELINE_FILENAME,
        line: 1,
        rule: 'meta/no-baseline-increase',
        message: `Cannot downgrade ${BASELINE_FILENAME} schema from v2 to v${headRaw.version}.`,
      },
    ];
  }
  if (baseRaw.version !== 2) return [];
  const baseRules = new Set(baseRaw.rules);
  for (const file of Object.keys(headRaw.counts).sort()) {
    const headRules = headRaw.counts[file];
    for (const rule of Object.keys(headRules).sort()) {
      if (!baseRules.has(rule)) continue;
      const prev = baseRaw.counts[file]?.[rule] ?? 0;
      const next = headRules[rule];
      if (next > prev) {
        errors.push({
          file: BASELINE_FILENAME,
          line: 1,
          rule: 'meta/no-baseline-increase',
          message: `Baseline increased for ${file} [${rule}]: ${prev} -> ${next}.`,
        });
      }
    }
  }
  return errors;
}

function tryGit(rootDir, gitArgs) {
  try {
    return execFileSync('git', gitArgs, {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

export function checkBaselineNotIncreased({ rootDir, baseRef, requireBaseRef }) {
  const refOk = tryGit(rootDir, ['rev-parse', '--verify', '--quiet', baseRef]);
  if (refOk === null) {
    if (!requireBaseRef) return [];
    return [
      {
        file: BASELINE_FILENAME,
        line: 1,
        rule: 'meta/no-baseline-increase',
        message: `Required base ref "${baseRef}" is not available to verify ${BASELINE_FILENAME}.`,
      },
    ];
  }
  const baseText = tryGit(rootDir, ['show', `${baseRef}:${BASELINE_FILENAME}`]);
  const baseRaw = baseText === null ? null : parseBaselineRaw(JSON.parse(baseText), `${baseRef}:${BASELINE_FILENAME}`);
  const baseHasArchCheck = tryGit(rootDir, ['cat-file', '-e', `${baseRef}:scripts/arch-check/run.mjs`]) !== null;
  const headRaw = readBaselineObject(rootDir);
  return compareBaselineObjects(baseRaw, headRaw, baseHasArchCheck);
}

export function initBaseline(rootDir, violations) {
  const filePath = path.join(rootDir, BASELINE_FILENAME);
  if (fs.existsSync(filePath)) {
    throw new Error(`${BASELINE_FILENAME} already exists. Use --ratchet to shrink it.`);
  }
  return writeBaseline(rootDir, buildCounts(violations));
}

export function ratchetBaseline(rootDir, violations) {
  const filePath = path.join(rootDir, BASELINE_FILENAME);
  if (!fs.existsSync(filePath)) {
    const total = violations.length;
    if (total > 0) {
      throw new Error(`No ${BASELINE_FILENAME} exists (zero-debt mode). Refusing to create baseline for ${total} violation(s).`);
    }
    return { deleted: true, total: 0, previous: 0 };
  }
  const comparison = compareWithBaseline(rootDir, violations);
  if (comparison.added.length > 0) {
    const sample = comparison.added
      .slice(0, 5)
      .map((item) => `  + ${item.file} [${item.rule}] ${item.baseline} -> ${item.actual}`)
      .join('\n');
    throw new Error(`Refusing to ratchet upward: ${comparison.added.length} new/increased violation(s):\n${sample}`);
  }
  const result = writeBaseline(rootDir, comparison.actual);
  return { ...result, previous: comparison.totalBaseline };
}
