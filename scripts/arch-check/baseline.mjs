import fs from 'node:fs';
import path from 'node:path';
import { RULES } from './rules.mjs';

export const BASELINE_FILENAME = 'arch-baseline.json';

export function buildCounts(violations) {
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

export function sumCounts(counts) {
  let total = 0;
  for (const byRule of Object.values(counts)) {
    for (const value of Object.values(byRule)) total += value;
  }
  return total;
}

export function loadBaseline(rootDir) {
  const filePath = path.join(rootDir, BASELINE_FILENAME);
  if (!fs.existsSync(filePath)) return null;
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!raw || raw.version !== 1 || typeof raw.counts !== 'object' || raw.counts === null) {
    throw new Error(`Invalid ${BASELINE_FILENAME}: expected { version: 1, counts: { ... } }`);
  }
  return raw.counts;
}

export function writeBaseline(rootDir, counts) {
  const filePath = path.join(rootDir, BASELINE_FILENAME);
  const total = sumCounts(counts);
  if (total === 0) {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    return { deleted: true, total: 0 };
  }
  fs.writeFileSync(filePath, `${JSON.stringify({ version: 1, counts }, null, 2)}\n`, 'utf8');
  return { deleted: false, total };
}

export function summarizeCounts(counts) {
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

export function initBaseline(rootDir, violations) {
  const filePath = path.join(rootDir, BASELINE_FILENAME);
  if (fs.existsSync(filePath)) {
    throw new Error(`${BASELINE_FILENAME} already exists. Use --ratchet to shrink it.`);
  }
  const counts = buildCounts(violations);
  return writeBaseline(rootDir, counts);
}

export function ratchetBaseline(rootDir, violations) {
  const filePath = path.join(rootDir, BASELINE_FILENAME);
  if (!fs.existsSync(filePath)) {
    const total = violations.length;
    if (total > 0) {
      throw new Error(
        `No ${BASELINE_FILENAME} exists (zero-debt mode). Refusing to create baseline for ${total} violation(s).`
      );
    }
    return { deleted: true, total: 0, previous: 0 };
  }
  const comparison = compareWithBaseline(rootDir, violations);
  if (comparison.added.length > 0) {
    const sample = comparison.added
      .slice(0, 5)
      .map((item) => `  + ${item.file} [${item.rule}] ${item.baseline} -> ${item.actual}`)
      .join('\n');
    throw new Error(
      `Refusing to ratchet upward: ${comparison.added.length} new/increased violation(s):\n${sample}`
    );
  }
  const result = writeBaseline(rootDir, comparison.actual);
  return { ...result, previous: comparison.totalBaseline };
}
