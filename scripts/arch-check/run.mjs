import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeProject } from './analyzers.mjs';
import {
  BASELINE_FILENAME,
  compareWithBaseline,
  initBaseline,
  ratchetBaseline,
} from './baseline.mjs';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = new Set(process.argv.slice(2));

function getAddedExceptionsFromGit() {
  try {
    const diff = execFileSync(
      'git',
      ['diff', '--unified=0', 'origin/main...HEAD', '--', 'src', 'server'],
      { cwd: ROOT_DIR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    );
    const found = [];
    let currentFile = '';
    for (const line of diff.split(/\r?\n/)) {
      if (line.startsWith('+++ b/')) {
        currentFile = line.slice(6);
      } else if (line.startsWith('+') && !line.startsWith('+++ ') && line.includes('arch-exception')) {
        found.push(`${currentFile}: ${line.slice(1).trim()}`);
      }
    }
    return found;
  } catch {
    return [];
  }
}

function formatTable(obj) {
  const entries = Object.entries(obj).sort(([, a], [, b]) => b - a);
  if (entries.length === 0) return '  (none)';
  const width = Math.max(...entries.map(([k]) => k.length));
  return entries.map(([k, v]) => `  ${k.padEnd(width)}  ${v}`).join('\n');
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
    `- Meta/exception errors: **${metaErrors.length}**`,
    `- Active exceptions: **${activeExceptions.length}**`,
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
    lines.push('### ARCHITECTURE EXCEPTIONS (Requires Visibility)', '');
    if (gitExceptions.length > 0) {
      lines.push('**Added/modified on this branch:**');
      for (const item of gitExceptions) lines.push(`- \`${item}\``);
      lines.push('');
    }
    if (activeExceptions.length > 0) {
      lines.push('**All active exceptions:**');
      for (const ex of activeExceptions) {
        lines.push(`- \`${ex.file}:${ex.line}\` (\`${ex.rule}\`): ${ex.reason}`);
      }
      lines.push('');
    }
  }
  fs.appendFileSync(summaryPath, `${lines.join('\n')}\n`, 'utf8');
}

function main() {
  const { violations, metaErrors, activeExceptions, stats } = analyzeProject(ROOT_DIR);

  if (args.has('--init-baseline')) {
    if (metaErrors.length > 0) {
      console.error(`Cannot initialize baseline with ${metaErrors.length} meta/exception error(s):`);
      for (const err of metaErrors) {
        console.error(`  ${err.file}:${err.line} [${err.rule}] ${err.message}`);
      }
      process.exit(1);
    }
    const result = initBaseline(ROOT_DIR, violations);
    console.log(
      result.deleted
        ? 'No violations found; no baseline file created (zero-debt mode active).'
        : `Created ${BASELINE_FILENAME} with ${result.total} baselined violations across ${stats.scannedFiles} files.`
    );
    return;
  }

  if (args.has('--ratchet')) {
    if (metaErrors.length > 0) {
      console.error(`Cannot ratchet with ${metaErrors.length} meta/exception error(s):`);
      for (const err of metaErrors) {
        console.error(`  ${err.file}:${err.line} [${err.rule}] ${err.message}`);
      }
      process.exit(1);
    }
    const result = ratchetBaseline(ROOT_DIR, violations);
    if (result.deleted) {
      console.log(`Baseline reached 0 (from ${result.previous}) and ${BASELINE_FILENAME} was deleted.`);
    } else {
      console.log(`Ratcheted ${BASELINE_FILENAME}: ${result.previous} -> ${result.total}.`);
    }
    return;
  }

  const gitExceptions = getAddedExceptionsFromGit();

  if (args.has('--exceptions')) {
    console.log('=== ARCHITECTURE EXCEPTIONS ===');
    if (activeExceptions.length === 0) {
      console.log('  (none)');
    } else {
      for (const ex of activeExceptions) {
        console.log(`  ${ex.file}:${ex.line} [${ex.rule}] ${ex.reason}`);
      }
    }
    if (metaErrors.length > 0) {
      console.error('\n=== META / EXCEPTION ERRORS ===');
      for (const err of metaErrors) {
        console.error(`  ${err.file}:${err.line} [${err.rule}] ${err.message}`);
      }
      process.exit(1);
    }
    return;
  }

  const report = compareWithBaseline(ROOT_DIR, violations);

  console.log(`=== ARCHITECTURE & DESIGN-SYSTEM GATES (${stats.scannedFiles} files scanned) ===`);
  if (report.hasBaseline) {
    console.log(
      `Baseline debt: ${report.totalActual} remaining (frozen baseline: ${report.totalBaseline})`
    );
  } else {
    console.log(`Zero-debt mode (no ${BASELINE_FILENAME}): ${report.totalActual} violation(s)`);
  }

  if (report.totalActual > 0) {
    console.log('\nBy category:');
    console.log(formatTable(report.byCategory));
    console.log('\nBy rule:');
    console.log(formatTable(report.byRule));
  }

  if (activeExceptions.length > 0 || gitExceptions.length > 0) {
    console.log('\n=== ARCHITECTURE EXCEPTIONS ===');
    if (gitExceptions.length > 0) {
      console.log('Added/modified on this branch:');
      for (const item of gitExceptions) console.log(`  ! ${item}`);
    }
    if (activeExceptions.length > 0) {
      console.log('Active exceptions:');
      for (const ex of activeExceptions) {
        console.log(`  ${ex.file}:${ex.line} [${ex.rule}] ${ex.reason}`);
      }
    }
  }

  if (args.has('--all') && violations.length > 0) {
    console.log('\nAll violations:');
    for (const v of violations) {
      console.log(`  ${v.file}:${v.line} [${v.rule}] ${v.message}`);
    }
  }

  writeStepSummary(report, metaErrors, activeExceptions, gitExceptions);

  let failed = false;

  if (metaErrors.length > 0) {
    failed = true;
    console.error(`\nFAIL: ${metaErrors.length} meta/exception error(s):`);
    for (const err of metaErrors) {
      console.error(`  ${err.file}:${err.line} [${err.rule}] ${err.message}`);
    }
  }

  if (report.added.length > 0) {
    failed = true;
    console.error(`\nFAIL: ${report.added.length} new/increased violation(s):`);
    const addedSet = new Set(report.added.map((item) => `${item.file}::${item.rule}`));
    for (const item of report.added) {
      console.error(`  + ${item.file} [${item.rule}] ${item.baseline} -> ${item.actual} (+${item.delta})`);
    }
    console.error('\nDetails:');
    for (const v of violations) {
      if (addedSet.has(`${v.file}::${v.rule}`)) {
        console.error(`  ${v.file}:${v.line} [${v.rule}] ${v.message}`);
      }
    }
  }

  if (report.stale.length > 0) {
    failed = true;
    console.error(`\nFAIL: ${report.stale.length} stale baseline entr(ies). Run: npm run check:arch:ratchet`);
    for (const item of report.stale) {
      console.error(`  - ${item.file} [${item.rule}] ${item.baseline} -> ${item.actual} (${item.delta})`);
    }
  }

  if (failed) {
    process.exit(1);
  }
  console.log('\nPASS: No new violations, no stale baseline entries, no invalid exceptions.');
}

main();
