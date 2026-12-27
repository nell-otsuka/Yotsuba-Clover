import {
  BOILERPLATE_CONTAINS_RE,
  BOILERPLATE_EXACT_RE,
  FILE_LEVEL_RULES,
  RULES,
  THRESHOLDS,
} from './rules.mjs';

const ARCH_EXC_VALID_RE = /^arch-exception\(([^)\s]+)\):\s*(.+)$/;
const ESLINT_DISABLE_RE = /\beslint-disable(?:-next-line|-line)?\b([^\r\n]*)/;
const ARCH_RULE_PREFIX_RE = /^(?:ds|soc|mod|dup|dead|arch-)/;

function getLineNumber(text, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function collectComments(sourceText) {
  const comments = [];
  // Strip strings safely via simple scanner so URLs like http:// or strings containing tokens are skipped.
  let i = 0;
  const len = sourceText.length;
  while (i < len) {
    const ch = sourceText[i];
    const next = sourceText[i + 1];
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      i += 1;
      while (i < len) {
        if (sourceText[i] === '\\') {
          i += 2;
          continue;
        }
        if (sourceText[i] === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      continue;
    }
    if (ch === '/' && next === '/') {
      const start = i;
      i += 2;
      while (i < len && sourceText[i] !== '\n' && sourceText[i] !== '\r') i += 1;
      comments.push({
        line: getLineNumber(sourceText, start),
        text: sourceText.slice(start + 2, i).trim(),
      });
      continue;
    }
    if (ch === '/' && next === '*') {
      const start = i;
      i += 2;
      while (i < len && !(sourceText[i] === '*' && sourceText[i + 1] === '/')) i += 1;
      const body = sourceText.slice(start + 2, i);
      comments.push({
        line: getLineNumber(sourceText, start),
        text: body.replace(/^\s*\*?\s*/gm, ' ').trim(),
      });
      i += 2;
      continue;
    }
    i += 1;
  }
  return comments;
}

function findNextCodeLine(lines, startLine) {
  for (let l = startLine + 1; l <= lines.length; l += 1) {
    const trimmed = lines[l - 1].trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) continue;
    return l;
  }
  return startLine;
}

function validateExceptionComment(file, line, text) {
  const match = ARCH_EXC_VALID_RE.exec(text);
  if (!match) {
    return {
      error: {
        file,
        line,
        rule: 'meta/invalid-exception',
        message:
          'Malformed arch-exception comment. Use: // arch-exception(<rule-id>): <explanation (>= 25 chars)>',
      },
    };
  }
  const ruleId = match[1].trim();
  const reason = match[2].trim();
  if (ruleId.includes('*')) {
    return {
      error: {
        file,
        line,
        rule: 'meta/invalid-exception',
        message: `Wildcard rule ID "${ruleId}" is not allowed in arch-exception.`,
      },
    };
  }
  if (!(ruleId in RULES) || ruleId.startsWith('meta/')) {
    return {
      error: {
        file,
        line,
        rule: 'meta/invalid-exception',
        message: `Unknown or non-exemptible rule ID "${ruleId}" in arch-exception.`,
      },
    };
  }
  const words = reason.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (
    reason.length < THRESHOLDS.minExceptionReasonChars ||
    words.length < THRESHOLDS.minExceptionReasonWords
  ) {
    return {
      error: {
        file,
        line,
        rule: 'meta/invalid-exception',
        message: `arch-exception(${ruleId}) reason must be at least ${THRESHOLDS.minExceptionReasonChars} chars and ${THRESHOLDS.minExceptionReasonWords} words.`,
      },
    };
  }
  if (
    BOILERPLATE_CONTAINS_RE.test(reason) ||
    (BOILERPLATE_EXACT_RE.test(reason) && reason.length < 40)
  ) {
    return {
      error: {
        file,
        line,
        rule: 'meta/invalid-exception',
        message: `arch-exception(${ruleId}) reason uses boilerplate wording instead of explaining the real constraint.`,
      },
    };
  }
  return { exception: { file, line, ruleId, reason } };
}

function checkSilentDisable(file, line, text) {
  const match = ESLINT_DISABLE_RE.exec(text);
  if (!match) return null;
  const rawRest = match[1].split('--')[0].trim();
  if (!rawRest) {
    return {
      file,
      line,
      rule: 'meta/no-silent-disable',
      message: 'Blanket eslint-disable without a specific rule name is banned.',
    };
  }
  const rules = rawRest
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  const archTarget = rules.find((name) => ARCH_RULE_PREFIX_RE.test(name));
  if (archTarget) {
    return {
      file,
      line,
      rule: 'meta/no-silent-disable',
      message: `eslint-disable cannot target architecture rule "${archTarget}". Use arch-exception(...) instead.`,
    };
  }
  return null;
}

export function parseFileDirectives(file, sourceText) {
  const lines = sourceText.split(/\r?\n/);
  const comments = collectComments(sourceText);
  const exceptions = [];
  const metaErrors = [];

  for (const comment of comments) {
    const disableErr = checkSilentDisable(file, comment.line, comment.text);
    if (disableErr) metaErrors.push(disableErr);

    if (comment.text.includes('arch-exception')) {
      const checked = validateExceptionComment(file, comment.line, comment.text);
      if (checked.error) {
        metaErrors.push(checked.error);
      } else {
        exceptions.push({
          ...checked.exception,
          targetLine: findNextCodeLine(lines, comment.line),
          isFileScope: comment.line <= 15 || FILE_LEVEL_RULES.has(checked.exception.ruleId),
          used: false,
        });
      }
    }
  }

  return { exceptions, metaErrors };
}

export function applyExceptions(fileViolations, directives) {
  const remaining = [];
  const activeExceptions = [];
  const metaErrors = [...directives.metaErrors];

  for (const v of fileViolations) {
    const matcher = directives.exceptions.find((ex) => {
      if (ex.ruleId !== v.rule) return false;
      if (ex.line === v.line || ex.targetLine === v.line) return true;
      if (ex.isFileScope && FILE_LEVEL_RULES.has(v.rule)) return true;
      if (ex.line <= 15 && !FILE_LEVEL_RULES.has(v.rule)) return true;
      return false;
    });
    if (matcher) {
      matcher.used = true;
      activeExceptions.push({
        file: v.file,
        line: matcher.line,
        rule: matcher.ruleId,
        reason: matcher.reason,
        suppressedLine: v.line,
      });
    } else {
      remaining.push(v);
    }
  }

  for (const ex of directives.exceptions) {
    if (!ex.used) {
      metaErrors.push({
        file: ex.file,
        line: ex.line,
        rule: 'meta/invalid-exception',
        message: `Unused/stale arch-exception(${ex.ruleId}). Remove it once the violation is gone.`,
      });
    }
  }

  return { remaining, activeExceptions, metaErrors };
}
