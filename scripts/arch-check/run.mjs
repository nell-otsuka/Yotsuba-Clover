import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeProject } from './analyzers.mjs';
import {
  BASELINE_FILENAME,
  checkBaselineNotIncreased,
  compareWithBaseline,
  initBaseline,
  ratchetBaseline,
} from './baseline.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function parseCliArgs(argv) {
  const flags = new Set();
  let baseRef = 'origin/main';
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--base-ref' && argv[i + 1]) {
      baseRef = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--base-ref=')) {
      baseRef = arg.slice('--base-ref='.length);
    } else {
      flags.add(arg);
    }
  }
  return {
    flags,
    baseRef,
    requireBaseRef: flags.has('--require-base-ref'),
  };
}

function getAddedExceptionsFromGit(baseRef) {
  try {
    const diff = execFileSync(
      'git',
      ['diff', '--unified=0', `${baseRef}...HEAD`, '--', 'src', 'server', 'scripts/arch-check'],
      { cwd: ROOT_DIR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    );
    const found = [];
    let currentFile = '';
    for (const line of diff.split(/\r?\n/)) {
      if (line.startsWith('+++ b/')) currentFile = line.slice(6);
      else if (line.startsWith('+') && !line.startsWith('+++ ') && line.includes('arch-exception')) {
        found.push(`${currentFile}: ${line.slice(1).trim()}`);
      }
    }
    return found;
  } catch {
    // Missing base ref in shallow or fresh local clones skips git-diff display.
    return [];
  }
}

function formatTable(obj) {
  const entries = Object.entries(obj).sort(([, a], [, b]) => b - a);
  if (entries.length === 0) return '  (none)';
  const width = Math.max(...entries.map(([k]) => k.length));
  return entries.map(([k, v]) => `  ${k.padEnd(width)}  ${v}`).join('\n');
}

function printErrors(label, errors) {
  console.error(`\n${label}`);
  for (const err of errors) {
    console.error(`  ${err.file}:${err.line} [${err.rule}] ${err.message}`);
  }
}

function writeStepSummary(report, metaErrors, activeExceptions, gitExceptions) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;
  const lines = [
    '## Architecture & Design-System Gates',
    '',
    report.hasBaseline
      ? `- Remaining baselined debt: **${report.totalActual}** (baseline: **${report.totalBaseline}**)`
      : `- Zero-debt mode: **${report.totalActual}** violations`,
    `- New/increased violations: **${report.added.length}**`,
    `- Stale baseline entries: **${report.stale.length}**`,
    `- Meta/exception/self-check errors: **${metaErrors.length}**`,
    `- Active exceptions & explained disables: **${activeExceptions.length}**`,
    '',
    '### Debt by Rule',
    '| Rule | Count |',
    '| --- | ---: |',
    ...Object.entries(report.byRule)
      .sort(([, a], [, b]) => b - a)
      .map(([rule, count]) => `| \`${rule}\` | ${count} |`),
    '',
  ];
  if (activeExceptions.length > 0 || gitExceptions.length > 0) {
    lines.push('### ARCHITECTURE EXCEPTIONS', '');
    for (const item of gitExceptions) lines.push(`- Added/modified: \`${item}\``);
    for (const ex of activeExceptions) {
      lines.push(`- \`${ex.file}:${ex.line}\` (\`${ex.rule}\`): ${ex.reason}`);
    }
    lines.push('');
  }
  fs.appendFileSync(summaryPath, `${lines.join('\n')}\n`, 'utf8');
}

function runSpecialMode(cli, result) {
  const { flags } = cli;
  const { violations, metaErrors, activeExceptions, stats } = result;
  if (flags.has('--init-baseline')) {
    if (metaErrors.length > 0) {
      printErrors(`Cannot initialize baseline with ${metaErrors.length} meta/self error(s):`, metaErrors);
      process.exit(1);
    }
    const init = initBaseline(ROOT_DIR, violations);
    console.log(
      init.deleted
        ? 'No violations found; no baseline file created (zero-debt mode active).'
        : `Created ${BASELINE_FILENAME} with ${init.total} baselined violations across ${stats.scannedFiles} files.`
    );
    return true;
  }
  if (flags.has('--ratchet')) {
    if (metaErrors.length > 0) {
      printErrors(`Cannot ratchet with ${metaErrors.length} meta/self error(s):`, metaErrors);
      process.exit(1);
    }
    const ratcheted = ratchetBaseline(ROOT_DIR, violations);
    console.log(
      ratcheted.deleted
        ? `Baseline reached 0 (from ${ratcheted.previous}) and ${BASELINE_FILENAME} was deleted.`
        : `Ratcheted ${BASELINE_FILENAME}: ${ratcheted.previous} -> ${ratcheted.total}.`
    );
    return true;
  }
  if (flags.has('--exceptions')) {
    console.log('=== ARCHITECTURE EXCEPTIONS ===');
    if (activeExceptions.length === 0) console.log('  (none)');
    for (const ex of activeExceptions) console.log(`  ${ex.file}:${ex.line} [${ex.rule}] ${ex.reason}`);
    if (metaErrors.length > 0) {
      printErrors('=== META / EXCEPTION ERRORS ===', metaErrors);
      process.exit(1);
    }
    return true;
  }
  return false;
}

function reportFailures(report, violations, metaErrors) {
  let failed = false;
  if (metaErrors.length > 0) {
    failed = true;
    printErrors(`FAIL: ${metaErrors.length} meta/exception/self-check error(s):`, metaErrors);
  }
  if (report.added.length > 0) {
    failed = true;
    const addedSet = new Set(report.added.map((item) => `${item.file}::${item.rule}`));
    console.error(`\nFAIL: ${report.added.length} new/increased violation(s):`);
    for (const item of report.added) {
      console.error(`  + ${item.file} [${item.rule}] ${item.baseline} -> ${item.actual} (+${item.delta})`);
    }
    printErrors(
      'Details:',
      violations.filter((v) => addedSet.has(`${v.file}::${v.rule}`))
    );
  }
  if (report.stale.length > 0) {
    failed = true;
    console.error(`\nFAIL: ${report.stale.length} stale baseline entr(ies). Run: npm run check:arch:ratchet`);
    for (const item of report.stale) {
      console.error(`  - ${item.file} [${item.rule}] ${item.baseline} -> ${item.actual} (${item.delta})`);
    }
  }
  return failed;
}

function main() {
  const cli = parseCliArgs(process.argv.slice(2));
  const result = analyzeProject(ROOT_DIR);
  if (runSpecialMode(cli, result)) return;

  const tamperErrors = checkBaselineNotIncreased({
    rootDir: ROOT_DIR,
    baseRef: cli.baseRef,
    requireBaseRef: cli.requireBaseRef,
  });
  const metaErrors = [...tamperErrors, ...result.metaErrors];
  const gitExceptions = getAddedExceptionsFromGit(cli.baseRef);
  const report = compareWithBaseline(ROOT_DIR, result.violations);

  console.log(`=== ARCHITECTURE & DESIGN-SYSTEM GATES (${result.stats.scannedFiles} files scanned) ===`);
  console.log(
    report.hasBaseline
      ? `Baseline debt: ${report.totalActual} remaining (frozen baseline: ${report.totalBaseline})`
      : `Zero-debt mode (no ${BASELINE_FILENAME}): ${report.totalActual} violation(s)`
  );
  if (report.totalActual > 0) {
    console.log(`\nBy category:\n${formatTable(report.byCategory)}`);
    console.log(`\nBy rule:\n${formatTable(report.byRule)}`);
  }
  if (result.activeExceptions.length > 0 || gitExceptions.length > 0) {
    console.log('\n=== ARCHITECTURE EXCEPTIONS ===');
    for (const item of gitExceptions) console.log(`  ! ${item}`);
    for (const ex of result.activeExceptions) console.log(`  ${ex.file}:${ex.line} [${ex.rule}] ${ex.reason}`);
  }
  if (cli.flags.has('--all') && result.violations.length > 0) {
    console.log('\nAll violations:');
    for (const v of result.violations) console.log(`  ${v.file}:${v.line} [${v.rule}] ${v.message}`);
  }
  writeStepSummary(report, metaErrors, result.activeExceptions, gitExceptions);
  if (reportFailures(report, result.violations, metaErrors)) process.exit(1);
  console.log('\nPASS: No new violations, no stale baseline entries, no invalid exceptions.');
}

main();
