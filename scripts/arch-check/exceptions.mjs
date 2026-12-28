import ts from 'typescript';
import { BOILERPLATE_CONTAINS_RE, BOILERPLATE_EXACT_RE } from './patterns.mjs';
import { FILE_LEVEL_RULES, RULES, THRESHOLDS } from './rules.mjs';

const ARCH_EXC_VALID_RE = /^arch-exception\(([^)\s]+)\):\s*(.+)$/;
const ESLINT_DISABLE_RE = /\beslint-disable(?:-next-line|-line)?\b([^\r\n]*)/;
const TS_BAN_RE = /@ts-(?:ignore|nocheck)\b/;
const TS_EXPECT_ERR_RE = /@ts-expect-error\b([^\r\n]*)/;
const ARCH_RULE_PREFIX_RE = /^(?:ds|soc|mod|dup|dead|ts|arch-)/;

function getLineNumber(text, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function normalizeComment(raw) {
  if (raw.startsWith('//')) return raw.slice(2).trim();
  if (raw.startsWith('/*')) {
    return raw.slice(2, raw.endsWith('*/') ? -2 : undefined).replace(/^\s*\*?\s*/gm, ' ').trim();
  }
  return raw.trim();
}

function addCommentRanges(ranges, sourceText, seen, comments) {
  if (!ranges) return;
  for (const range of ranges) {
    if (seen.has(range.pos)) continue;
    seen.add(range.pos);
    comments.push({
      line: getLineNumber(sourceText, range.pos),
      text: normalizeComment(sourceText.slice(range.pos, range.end)),
    });
  }
}

const CONTAINER_CLOSER_KINDS = new Set(
  [
    'Block',
    'ObjectLiteralExpression',
    'ArrayLiteralExpression',
    'CaseBlock',
    'CallExpression',
    'JsxElement',
    'JsxFragment',
    'JsxExpression',
  ].map((name) => ts.SyntaxKind[name])
);

function collectAstComments(sf) {
  const sourceText = sf.text;
  const seen = new Set();
  const comments = [];
  const visit = (node) => {
    addCommentRanges(ts.getLeadingCommentRanges(sourceText, node.pos), sourceText, seen, comments);
    addCommentRanges(ts.getTrailingCommentRanges(sourceText, node.end), sourceText, seen, comments);
    if (CONTAINER_CLOSER_KINDS.has(node.kind)) {
      const last = node.getLastToken(sf);
      if (last) {
        addCommentRanges(ts.getLeadingCommentRanges(sourceText, last.pos), sourceText, seen, comments);
        addCommentRanges(ts.getTrailingCommentRanges(sourceText, last.pos), sourceText, seen, comments);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  addCommentRanges(
    ts.getLeadingCommentRanges(sourceText, sf.endOfFileToken.pos),
    sourceText,
    seen,
    comments
  );
  comments.sort((a, b) => a.line - b.line);
  return comments;
}

function collectCssComments(sourceText) {
  const comments = [];
  let i = 0;
  while (i < sourceText.length) {
    if (sourceText[i] === '/' && sourceText[i + 1] === '*') {
      const start = i;
      i += 2;
      while (i < sourceText.length && !(sourceText[i] === '*' && sourceText[i + 1] === '/')) i += 1;
      const raw = sourceText.slice(start, Math.min(sourceText.length, i + 2));
      comments.push({ line: getLineNumber(sourceText, start), text: normalizeComment(raw) });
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

function makeIssue(file, line, rule, message) {
  return { file, line, rule, message };
}

function hasStrongReason(reason, minChars, minWords) {
  const words = reason.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (reason.length < minChars || words.length < minWords) return false;
  return !(BOILERPLATE_CONTAINS_RE.test(reason) || (BOILERPLATE_EXACT_RE.test(reason) && reason.length < 40));
}

function validateExceptionComment(file, line, text) {
  const match = ARCH_EXC_VALID_RE.exec(text);
  if (!match) {
    return {
      error: makeIssue(
        file,
        line,
        'meta/invalid-exception',
        'Malformed arch-exception comment. Use: // arch-exception(<rule-id>): <explanation (>= 25 chars)>'
      ),
    };
  }
  const ruleId = match[1].trim();
  const reason = match[2].trim();
  if (ruleId.includes('*') || !(ruleId in RULES) || ruleId.startsWith('meta/')) {
    return {
      error: makeIssue(
        file,
        line,
        'meta/invalid-exception',
        `Unknown, wildcard, or non-exemptible rule ID "${ruleId}" in arch-exception.`
      ),
    };
  }
  if (!hasStrongReason(reason, THRESHOLDS.minExceptionReasonChars, THRESHOLDS.minExceptionReasonWords)) {
    return {
      error: makeIssue(
        file,
        line,
        'meta/invalid-exception',
        `arch-exception(${ruleId}) needs >= ${THRESHOLDS.minExceptionReasonChars} chars, >= ${THRESHOLDS.minExceptionReasonWords} words, and no boilerplate.`
      ),
    };
  }
  return { exception: { file, line, ruleId, reason } };
}

function checkExpectError(file, line, text) {
  const match = TS_EXPECT_ERR_RE.exec(text);
  if (!match) return null;
  const reason = match[1].replace(/^[\s:-]+/, '').trim();
  if (!hasStrongReason(reason, THRESHOLDS.minDisableReasonChars, THRESHOLDS.minDisableReasonWords)) {
    return {
      metaError: makeIssue(
        file,
        line,
        'meta/no-silent-disable',
        `@ts-expect-error requires a real explanation (>= ${THRESHOLDS.minDisableReasonChars} chars, >= ${THRESHOLDS.minDisableReasonWords} words).`
      ),
    };
  }
  return { explained: { file, line, rule: '@ts-expect-error', reason, suppressedLine: line } };
}

function checkEslintDisable(file, line, text) {
  const match = ESLINT_DISABLE_RE.exec(text);
  if (!match) return null;
  const parts = match[1].split('--');
  const rawRest = parts[0].trim();
  if (!rawRest) {
    return {
      metaError: makeIssue(
        file,
        line,
        'meta/no-silent-disable',
        'Blanket eslint-disable without a specific rule name is banned.'
      ),
    };
  }
  const archTarget = rawRest
    .split(',')
    .map((part) => part.trim())
    .find((name) => ARCH_RULE_PREFIX_RE.test(name));
  if (archTarget) {
    return {
      metaError: makeIssue(
        file,
        line,
        'meta/no-silent-disable',
        `eslint-disable cannot target architecture rule "${archTarget}". Use arch-exception(...) instead.`
      ),
    };
  }
  const reason = parts.slice(1).join('--').trim();
  if (!hasStrongReason(reason, THRESHOLDS.minDisableReasonChars, THRESHOLDS.minDisableReasonWords)) {
    return {
      disableViolation: makeIssue(
        file,
        line,
        'ts/no-unexplained-disable',
        `eslint-disable (${rawRest}) must include "-- <reason>" (>= ${THRESHOLDS.minDisableReasonChars} chars, >= ${THRESHOLDS.minDisableReasonWords} words).`
      ),
    };
  }
  return { explained: { file, line, rule: `eslint-disable(${rawRest})`, reason, suppressedLine: line } };
}

function evaluateComments(file, sourceText, comments) {
  const lines = sourceText.split(/\r?\n/);
  const exceptions = [];
  const metaErrors = [];
  const disableViolations = [];
  const explainedDisables = [];

  for (const comment of comments) {
    const banned = TS_BAN_RE.exec(comment.text);
    if (banned) {
      metaErrors.push(makeIssue(file, comment.line, 'meta/no-silent-disable', `${banned[0]} is banned.`));
    }
    const expectCheck = checkExpectError(file, comment.line, comment.text);
    if (expectCheck?.metaError) metaErrors.push(expectCheck.metaError);
    if (expectCheck?.explained) explainedDisables.push(expectCheck.explained);
    const eslintCheck = checkEslintDisable(file, comment.line, comment.text);
    if (eslintCheck?.metaError) metaErrors.push(eslintCheck.metaError);
    if (eslintCheck?.disableViolation) disableViolations.push(eslintCheck.disableViolation);
    if (eslintCheck?.explained) explainedDisables.push(eslintCheck.explained);
    if (!comment.text.includes('arch-exception')) continue;
    const checked = validateExceptionComment(file, comment.line, comment.text);
    if (checked.error) metaErrors.push(checked.error);
    else {
      exceptions.push({
        ...checked.exception,
        targetLine: findNextCodeLine(lines, comment.line),
        isFileScope: FILE_LEVEL_RULES.has(checked.exception.ruleId),
        used: false,
      });
    }
  }
  return { exceptions, metaErrors, disableViolations, explainedDisables };
}

export function parseFileDirectives(file, sourceText, sf) {
  const parsed = sf ?? ts.createSourceFile(file, sourceText, ts.ScriptTarget.Latest, true);
  return evaluateComments(file, sourceText, collectAstComments(parsed));
}

export function parseCssDirectives(file, sourceText) {
  return evaluateComments(file, sourceText, collectCssComments(sourceText));
}

export function applyExceptions(fileViolations, directives) {
  const remaining = [];
  const activeExceptions = [...directives.explainedDisables];
  const metaErrors = [...directives.metaErrors];
  const allViolations = [...fileViolations, ...directives.disableViolations];

  for (const v of allViolations) {
    const matcher = directives.exceptions.find((ex) => {
      if (ex.ruleId !== v.rule) return false;
      if (ex.line === v.line || ex.targetLine === v.line) return true;
      return ex.isFileScope && ex.line <= 15;
    });
    if (!matcher) {
      remaining.push(v);
      continue;
    }
    matcher.used = true;
    activeExceptions.push({
      file: v.file,
      line: matcher.line,
      rule: matcher.ruleId,
      reason: matcher.reason,
      suppressedLine: v.line,
    });
  }

  for (const ex of directives.exceptions) {
    if (!ex.used) {
      metaErrors.push(
        makeIssue(
          ex.file,
          ex.line,
          'meta/invalid-exception',
          `Unused/stale arch-exception(${ex.ruleId}). Remove it once the violation is gone.`
        )
      );
    }
  }

  return { remaining, activeExceptions, metaErrors };
}
