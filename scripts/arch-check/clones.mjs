import crypto from 'node:crypto';
import ts from 'typescript';
import { THRESHOLDS, TOKEN_FILES } from './rules.mjs';

const LITERAL_KINDS = new Set([
  ts.SyntaxKind.StringLiteral,
  ts.SyntaxKind.NoSubstitutionTemplateLiteral,
  ts.SyntaxKind.NumericLiteral,
  ts.SyntaxKind.BigIntLiteral,
  ts.SyntaxKind.TemplateHead,
  ts.SyntaxKind.TemplateMiddle,
  ts.SyntaxKind.TemplateTail,
]);

function collectIgnoredRanges(sf) {
  const ranges = [];
  for (const st of sf.statements) {
    if (
      ts.isImportDeclaration(st) ||
      ts.isInterfaceDeclaration(st) ||
      ts.isTypeAliasDeclaration(st) ||
      (ts.isExportDeclaration(st) && st.isTypeOnly)
    ) {
      ranges.push([st.getStart(sf), st.getEnd()]);
    }
  }
  return ranges;
}

function isInRanges(pos, ranges) {
  for (const [start, end] of ranges) {
    if (pos >= start && pos < end) return true;
  }
  return false;
}

function tokenizeFile(entry) {
  const { rel, content, sf } = entry;
  const ignored = collectIgnoredRanges(sf);
  const lang = rel.endsWith('.tsx')
    ? ts.LanguageVariant.JSX
    : ts.LanguageVariant.Standard;
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, lang, content);
  const tokens = [];
  let kind = scanner.scan();
  while (kind !== ts.SyntaxKind.EndOfFileToken) {
    const start = scanner.getTokenPos();
    if (!isInRanges(start, ignored)) {
      const line = sf.getLineAndCharacterOfPosition(start).line + 1;
      let norm;
      if (kind === ts.SyntaxKind.Identifier) norm = '$ID';
      else if (LITERAL_KINDS.has(kind)) norm = '$LIT';
      else norm = ts.tokenToString(kind) ?? scanner.getTokenText();
      tokens.push({ norm, line });
    }
    kind = scanner.scan();
  }
  return tokens;
}

function markRange(coveredMap, file, startIdx, length) {
  let set = coveredMap.get(file);
  if (!set) {
    set = new Set();
    coveredMap.set(file, set);
  }
  for (let i = startIdx; i < startIdx + length; i += 1) set.add(i);
}

function isValidClonePair(origin, candidate, minTokens) {
  if (origin.file !== candidate.file) return true;
  return Math.abs(candidate.idx - origin.idx) >= minTokens;
}

function extendCloneLength(originTokens, dupTokens, origin, dup, minTokens) {
  const sameFile = origin.file === dup.file;
  let len = minTokens;
  while (origin.idx + len < originTokens.length && dup.idx + len < dupTokens.length) {
    if (sameFile && origin.idx + len >= dup.idx) break;
    if (originTokens[origin.idx + len].norm !== dupTokens[dup.idx + len].norm) break;
    len += 1;
  }
  return len;
}

function emitBucketClones(hits, state, push) {
  const { minTokens, minSpan, tokenMap, covered } = state;
  const ordered = [...hits].sort((a, b) => a.file.localeCompare(b.file) || a.idx - b.idx);
  const origin = ordered[0];
  const originTokens = tokenMap.get(origin.file);
  for (let i = 1; i < ordered.length; i += 1) {
    const dup = ordered[i];
    if (!isValidClonePair(origin, dup, minTokens)) continue;
    if (covered.get(dup.file)?.has(dup.idx)) continue;
    const dupTokens = tokenMap.get(dup.file);
    const len = extendCloneLength(originTokens, dupTokens, origin, dup, minTokens);
    const span = dupTokens[dup.idx + len - 1].line - dupTokens[dup.idx].line + 1;
    if (span < minSpan) continue;
    markRange(covered, dup.file, dup.idx, len);
    push(
      dup.file,
      dup.line,
      'dup/no-copy-paste-blocks',
      `Normalized clone (${len} tokens, ${span} lines) matches ${origin.file}:${origin.line}.`
    );
  }
}

export function checkClones(prodEntries, push) {
  const minTokens = THRESHOLDS.minCloneTokens;
  const minSpan = THRESHOLDS.minCloneSpanLines;
  const buckets = new Map();
  const tokenMap = new Map();

  for (const entry of prodEntries) {
    if (TOKEN_FILES.has(entry.rel) || entry.rel.endsWith('.d.ts')) continue;
    const tokens = tokenizeFile(entry);
    tokenMap.set(entry.rel, tokens);
    if (tokens.length < minTokens) continue;
    for (let i = 0; i <= tokens.length - minTokens; i += 1) {
      const sig = tokens
        .slice(i, i + minTokens)
        .map((t) => t.norm)
        .join(' ');
      const hash = crypto.createHash('sha1').update(sig).digest('hex');
      let list = buckets.get(hash);
      if (!list) {
        list = [];
        buckets.set(hash, list);
      }
      list.push({ file: entry.rel, idx: i, line: tokens[i].line });
    }
  }

  const state = { minTokens, minSpan, tokenMap, covered: new Map() };
  const candidates = [...buckets.values()].filter((hits) => hits.length >= 2);
  candidates.sort(
    (a, b) => a[0].file.localeCompare(b[0].file) || a[0].idx - b[0].idx
  );
  for (const hits of candidates) {
    emitBucketClones(hits, state, push);
  }
}
