import ts from 'typescript';
import { lineOf } from './files.mjs';
import {
  ARBITRARY_COLOR_CLASS_RE,
  ARBITRARY_Z_RE,
  BACKDROP_BLUR_RE,
  CURSOR_POINTER_RE,
  EMBEDDED_HEX_RE,
  FIXED_CLASS_RE,
  FOCUS_WITHIN_RE,
  HARDCODED_BRAND_RE,
  INLINE_COLOR_FN_RE,
  INSET_ZERO_RE,
  INVENTED_SELECTION_RE,
  LAYOUT_SHIFT_RE,
  META_SEP_RE,
  PLAIN_HEX_LITERAL_RE,
  RAW_OVERLAY_BG_RE,
  isColorTokenFile,
  isNativeControlPrimitive,
  isOverlayBackdropPrimitive,
  isScrollByAllowedFile,
  isSwipeSheetFile,
  isZIndexLayerFile,
} from './patterns.mjs';

function checkColorRules(rel, line, text, push) {
  if (isColorTokenFile(rel)) return;
  const hasArbitraryColor =
    ARBITRARY_COLOR_CLASS_RE.test(text) ||
    PLAIN_HEX_LITERAL_RE.test(text.trim()) ||
    INLINE_COLOR_FN_RE.test(text);
  if (hasArbitraryColor) {
    push(rel, line, 'ds/no-arbitrary-hex-color', 'Arbitrary hex or rgb/hsl/oklch color outside token files.');
  }
  if (HARDCODED_BRAND_RE.test(text)) {
    push(rel, line, 'ds/no-hardcoded-brand-palette', 'Use accent tokens instead of hardcoded pink/rose/fuchsia/purple/violet/indigo classes.');
  }
  if (INVENTED_SELECTION_RE.test(text)) {
    push(rel, line, 'ds/no-invented-selection-styles', 'Use bg-accent text-accent-fg for active selections; avoid accent borders/rings or grey active pills.');
  }
}

function checkBackdropAndZRules(rel, line, text, push) {
  const hasBackdrop =
    (RAW_OVERLAY_BG_RE.test(text) && BACKDROP_BLUR_RE.test(text)) ||
    (FIXED_CLASS_RE.test(text) && INSET_ZERO_RE.test(text) && RAW_OVERLAY_BG_RE.test(text));
  if (!isOverlayBackdropPrimitive(rel) && hasBackdrop) {
    push(rel, line, 'ds/no-raw-overlay-backdrop', 'Ad-hoc modal backdrop classes outside overlay primitives (use OVERLAY_BACKDROP_CLASS).');
  }
  for (const match of text.matchAll(ARBITRARY_Z_RE)) {
    const zValue = Number(match[1]);
    if (zValue >= 100 || !isZIndexLayerFile(rel)) {
      push(rel, line, 'ds/no-arbitrary-z-index', `Arbitrary ${match[0]} outside approved layout/overlay primitives (and >= 100 is always banned).`);
    }
  }
}

function checkStyleText(rel, line, text, push) {
  checkColorRules(rel, line, text, push);
  checkBackdropAndZRules(rel, line, text, push);
  if (FOCUS_WITHIN_RE.test(text)) {
    push(rel, line, 'ds/no-focus-within-hover-lock', 'Use focus-visible / has-[:focus-visible] instead of focus-within:.');
  }
  if (LAYOUT_SHIFT_RE.test(text)) {
    push(rel, line, 'ds/no-layout-shift-transitions', 'Avoid transition-all and active:scale- jiggle on interactive controls.');
  }
  if (CURSOR_POINTER_RE.test(text)) {
    push(rel, line, 'ds/no-inline-cursor-pointer', 'Remove inline cursor-pointer; pointer cursors are handled globally in src/index.css.');
  }
}

function getCalleeName(expr) {
  if (ts.isIdentifier(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr)) return expr.name.text;
  return '';
}

function hasSmoothBehaviorArg(callNode) {
  return callNode.arguments.some((arg) => {
    if (!ts.isObjectLiteralExpression(arg)) return false;
    return arg.properties.some(
      (prop) =>
        ts.isPropertyAssignment(prop) &&
        ts.isIdentifier(prop.name) &&
        prop.name.text === 'behavior' &&
        ts.isStringLiteral(prop.initializer) &&
        prop.initializer.text === 'smooth'
    );
  });
}

function checkCallRules(rel, sf, node, push) {
  const callee = getCalleeName(node.expression);
  const line = lineOf(sf, node.getStart(sf));
  const isBannedScroll =
    callee === 'scrollTo' ||
    callee === 'scrollIntoView' ||
    (callee === 'scrollBy' && !isScrollByAllowedFile(rel));
  if (isBannedScroll && hasSmoothBehaviorArg(node)) {
    push(rel, line, 'ds/no-smooth-page-scroll', `Avoid behavior: "smooth" on ${callee}().`);
  }
  if (callee === 'useSwipeToClose' && !isSwipeSheetFile(rel)) {
    push(rel, line, 'ds/swipe-only-on-sheets', 'useSwipeToClose is restricted to edge-anchored sheets, drawers, and toasts.');
  }
}

function checkSwipeImport(rel, sf, node, push) {
  if (isSwipeSheetFile(rel) || !ts.isStringLiteral(node.moduleSpecifier)) return;
  const spec = node.moduleSpecifier.text;
  const targetsSwipe = spec.endsWith('/useSwipeToClose') || spec === './useSwipeToClose';
  const named = node.importClause?.namedBindings;
  const importsHook =
    named &&
    ts.isNamedImports(named) &&
    named.elements.some((el) => (el.propertyName ?? el.name).text === 'useSwipeToClose');
  if (targetsSwipe || importsHook) {
    push(rel, lineOf(sf, node.getStart(sf)), 'ds/swipe-only-on-sheets', 'Do not import useSwipeToClose outside sheet/drawer primitives.');
  }
}

function checkMetaSeparatorNode(rel, sf, node, push) {
  if (ts.isJsxText(node) && META_SEP_RE.test(node.text)) {
    push(rel, lineOf(sf, node.getStart(sf)), 'ds/no-inline-meta-separators', 'Use MetaLine instead of literal middot, bullet, or pipe separators.');
    return;
  }
  const isJsxChildExpr =
    ts.isJsxExpression(node) &&
    node.expression &&
    (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent));
  if (!isJsxChildExpr) return;
  const expr = node.expression;
  const isLiteral = ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr);
  if (isLiteral && META_SEP_RE.test(expr.text)) {
    push(rel, lineOf(sf, expr.getStart(sf)), 'ds/no-inline-meta-separators', 'Use MetaLine instead of literal middot, bullet, or pipe separators.');
  }
}

function checkNativeTag(rel, sf, node, push) {
  if (!rel.endsWith('.tsx') || isNativeControlPrimitive(rel)) return;
  if (!ts.isJsxOpeningElement(node) && !ts.isJsxSelfClosingElement(node)) return;
  if (!ts.isIdentifier(node.tagName)) return;
  if (node.tagName.text === 'select' || node.tagName.text === 'dialog') {
    push(rel, lineOf(sf, node.getStart(sf)), 'ds/no-raw-select-or-dialog', `Native <${node.tagName.text}> tag found. Use shared UI select/overlay primitives.`);
  }
}

function extractStaticStyleText(expr) {
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return expr.text;
  if (ts.isTemplateExpression(expr)) {
    return [expr.head.text, ...expr.templateSpans.map((sp) => sp.literal.text)].join(' ');
  }
  return null;
}

function readStyleZIndex(expr) {
  if (ts.isNumericLiteral(expr)) return Number(expr.text);
  if (ts.isStringLiteral(expr) && /^\d+$/.test(expr.text.trim())) return Number(expr.text.trim());
  return null;
}

function checkStyleProp(rel, sf, prop, push) {
  if (!ts.isPropertyAssignment(prop)) return;
  const propName = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : '';
  const line = lineOf(sf, prop.getStart(sf));
  if (propName === 'zIndex') {
    const zVal = readStyleZIndex(prop.initializer);
    if (zVal !== null && zVal >= 100) {
      push(rel, line, 'ds/no-arbitrary-z-index', `Inline style zIndex ${zVal} >= 100 is banned.`);
    }
    return;
  }
  if (isColorTokenFile(rel)) return;
  const text = extractStaticStyleText(prop.initializer);
  if (text && !PLAIN_HEX_LITERAL_RE.test(text.trim()) && EMBEDDED_HEX_RE.test(text)) {
    push(rel, line, 'ds/no-arbitrary-hex-color', 'Arbitrary hex color in inline style outside token files.');
  }
}

function checkInlineStyleAttr(rel, sf, node, push) {
  if (!ts.isJsxAttribute(node) || !ts.isIdentifier(node.name) || node.name.text !== 'style') return;
  const init = node.initializer;
  if (!init || !ts.isJsxExpression(init) || !init.expression) return;
  let expr = init.expression;
  while (ts.isAsExpression(expr) || ts.isParenthesizedExpression(expr)) expr = expr.expression;
  if (!ts.isObjectLiteralExpression(expr)) return;
  for (const prop of expr.properties) checkStyleProp(rel, sf, prop, push);
}

export function checkDesignSystem(entry, push) {
  const { rel, sf } = entry;
  if (!rel.startsWith('src/')) return;

  const visit = (node) => {
    checkNativeTag(rel, sf, node, push);
    checkMetaSeparatorNode(rel, sf, node, push);
    checkInlineStyleAttr(rel, sf, node, push);
    if (ts.isImportDeclaration(node)) checkSwipeImport(rel, sf, node, push);
    if (ts.isCallExpression(node)) checkCallRules(rel, sf, node, push);
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      checkStyleText(rel, lineOf(sf, node.getStart(sf)), node.text, push);
    } else if (ts.isTemplateExpression(node)) {
      const combined = [node.head.text, ...node.templateSpans.map((sp) => sp.literal.text)].join(' ');
      checkStyleText(rel, lineOf(sf, node.getStart(sf)), combined, push);
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
}
