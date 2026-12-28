const CSS_HEX_RE = /#[0-9a-fA-F]{3,8}\b/g;
const CSS_COLOR_FN_RE = /(?:^|[^a-zA-Z0-9])((?:rgba?|hsla?|oklch)\(\s*\d)/gi;
const CSS_FOCUS_WITHIN_RE = /:focus-within\b/;
const CSS_TRANSITION_ALL_RE = /\btransition\s*:\s*all\b/;
const EXEMPT_HEADER_RE = /(?::root\b|@theme\b|autofill\b|::cue\b)/;

function stripCssComments(sourceText) {
  let out = '';
  let i = 0;
  while (i < sourceText.length) {
    if (sourceText[i] === '/' && sourceText[i + 1] === '*') {
      out += '  ';
      i += 2;
      while (i < sourceText.length && !(sourceText[i] === '*' && sourceText[i + 1] === '/')) {
        out += sourceText[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      if (i < sourceText.length) {
        out += '  ';
        i += 2;
      }
      continue;
    }
    out += sourceText[i];
    i += 1;
  }
  return out;
}

function isHexExemptStack(stack) {
  return stack.some((header) => EXEMPT_HEADER_RE.test(header));
}

function checkCssColors(rel, line, segment, inHexExempt, push) {
  if (inHexExempt || !segment) return;
  for (const match of segment.matchAll(CSS_HEX_RE)) {
    push(rel, line, 'ds/no-arbitrary-hex-color', `Raw hex color ${match[0]} in CSS outside :root/@theme/autofill/::cue.`);
  }
  for (const match of segment.matchAll(CSS_COLOR_FN_RE)) {
    push(rel, line, 'ds/no-arbitrary-hex-color', `Raw ${match[1]}...) color in CSS outside :root/@theme/autofill/::cue.`);
  }
}

function checkCssLineRules(rel, line, lineText, push) {
  if (CSS_FOCUS_WITHIN_RE.test(lineText)) {
    push(rel, line, 'ds/no-focus-within-hover-lock', 'Use :focus-visible / :has(:focus-visible) instead of :focus-within in CSS.');
  }
  if (CSS_TRANSITION_ALL_RE.test(lineText)) {
    push(rel, line, 'ds/no-layout-shift-transitions', 'Avoid transition: all in CSS; transition explicit properties.');
  }
}

export function checkCssFiles(cssEntries, push) {
  for (const entry of cssEntries) {
    const stripped = stripCssComments(entry.content);
    const stack = [];
    let header = '';
    let lineText = '';
    let segment = '';
    let line = 1;

    for (let i = 0; i < stripped.length; i += 1) {
      const ch = stripped[i];
      if (ch === '\n') {
        checkCssLineRules(entry.rel, line, lineText, push);
        checkCssColors(entry.rel, line, segment, isHexExemptStack(stack), push);
        line += 1;
        lineText = '';
        segment = '';
        header += ' ';
        continue;
      }
      lineText += ch;
      if (ch === '{') {
        checkCssColors(entry.rel, line, segment, isHexExemptStack(stack), push);
        stack.push(header.trim());
        header = '';
        segment = '';
      } else if (ch === '}') {
        checkCssColors(entry.rel, line, segment, isHexExemptStack(stack), push);
        stack.pop();
        header = '';
        segment = '';
      } else if (ch === ';') {
        header = '';
        segment += ch;
      } else {
        header += ch;
        segment += ch;
      }
    }
    if (lineText.trim()) {
      checkCssLineRules(entry.rel, line, lineText, push);
    }
    checkCssColors(entry.rel, line, segment, isHexExemptStack(stack), push);
  }
}
