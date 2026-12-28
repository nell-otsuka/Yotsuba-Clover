export const THRESHOLDS = {
  maxTsxLines: 350,
  maxSrcTsLines: 300,
  maxServerTsLines: 400,
  maxArchMjsLines: 300,
  maxFunctionLines: 80,
  maxComponentLines: 150,
  maxComplexity: 15,
  maxComponentComplexity: 20,
  maxNestingDepth: 4,
  maxViewHooks: 8,
  maxComponentProps: 12,
  maxParams: 6,
  minTinyNonTriviaLines: 15,
  minCloneTokens: 60,
  minCloneSpanLines: 10,
  minExceptionReasonChars: 25,
  minExceptionReasonWords: 4,
  minDisableReasonChars: 20,
  minDisableReasonWords: 3,
};

export const RULES = {
  'ds/no-arbitrary-hex-color': {
    category: 'design-system',
    description: 'Use shared color tokens/components instead of arbitrary hex or rgb/hsl/oklch literals.',
  },
  'ds/no-hardcoded-brand-palette': {
    category: 'design-system',
    description: 'Use accent tokens instead of hardcoded pink/rose/fuchsia/purple/violet/indigo palette classes.',
  },
  'ds/no-raw-overlay-backdrop': {
    category: 'design-system',
    description: 'Use OVERLAY_BACKDROP_CLASS or overlay primitives instead of ad-hoc backdrops.',
  },
  'ds/no-raw-select-or-dialog': {
    category: 'design-system',
    description: 'Use SelectMenu, ModalShell, SheetPanel, or PopoverPanel instead of native select/dialog.',
  },
  'ds/no-invented-selection-styles': {
    category: 'design-system',
    description: 'Use bg-accent text-accent-fg for active selections; avoid accent borders/rings or grey active pills.',
  },
  'ds/no-focus-within-hover-lock': {
    category: 'design-system',
    description: 'Use focus-visible / has-[:focus-visible] instead of focus-within: to avoid click-lock bugs.',
  },
  'ds/no-layout-shift-transitions': {
    category: 'design-system',
    description: 'Avoid transition-all and active:scale- jiggle on interactive controls.',
  },
  'ds/no-inline-cursor-pointer': {
    category: 'design-system',
    description: 'Cursor pointers are applied globally in src/index.css; remove inline cursor-pointer.',
  },
  'ds/no-arbitrary-z-index': {
    category: 'design-system',
    description: 'Keep z-[...] inside layout/overlay primitives and never use z-[>=100].',
  },
  'ds/no-smooth-page-scroll': {
    category: 'design-system',
    description: 'Avoid behavior: smooth on scrollTo/scrollIntoView (and scrollBy outside ScrollRow).',
  },
  'ds/swipe-only-on-sheets': {
    category: 'design-system',
    description: 'Restrict useSwipeToClose to edge-anchored sheets, drawers, and toasts.',
  },
  'ds/no-inline-meta-separators': {
    category: 'design-system',
    description: 'Use MetaLine instead of literal middot, bullet, or pipe separators in JSX text.',
  },
  'soc/no-circular-deps': {
    category: 'soc',
    description: 'Eliminate runtime circular import dependencies across modules.',
  },
  'soc/no-cross-feature-internals': {
    category: 'soc',
    description: 'Features may only import another feature via its public index.ts/index.tsx entry (or import type).',
  },
  'soc/ui-no-domain-imports': {
    category: 'soc',
    description: 'UI primitives in src/components/ui/ cannot import features, api clients, or domain hooks.',
  },
  'soc/components-no-feature-imports': {
    category: 'soc',
    description: 'Shared components in src/components/ cannot runtime-import src/features/.',
  },
  'soc/view-no-direct-api': {
    category: 'soc',
    description: 'UI files (src/App.tsx, src/app/, src/components/, src/features/) cannot runtime-import src/api/ directly; move calls into hooks.',
  },
  'soc/no-raw-fetch-outside-api': {
    category: 'soc',
    description: 'Frontend code outside src/api/ cannot call global fetch() directly.',
  },
  'soc/hooks-no-ui-imports': {
    category: 'soc',
    description: 'Hooks in src/hooks/ cannot runtime-import UI layers (src/app/, src/components/, src/features/).',
  },
  'soc/no-pass-through-api-hook': {
    category: 'soc',
    description: 'src/hooks/use*.ts files that import src/api/* must call at least one React hook rather than acting as pass-through API wrappers.',
  },
  'soc/pure-layer-imports': {
    category: 'soc',
    description: 'src/utils/, src/types/, and src/api/ cannot runtime-import react, hooks, or UI layers (src/app/, src/components/, src/features/).',
  },
  'soc/routes-stay-thin': {
    category: 'soc',
    description: 'Server route handlers cannot import fs/child_process/http/https or call fetch() directly.',
  },
  'soc/server-layer-boundaries': {
    category: 'soc',
    description: 'Enforce strict server layering (no store->routes, services->routes, routes->routes, utils->higher).',
  },
  'soc/no-cross-runtime-imports': {
    category: 'soc',
    description: 'Keep browser and Node runtimes isolated (no src->server/node:, no server->src/browser globals).',
  },
  'mod/max-file-lines': {
    category: 'modularity',
    description: 'Keep files below category line caps (tsx <= 350, src ts/mjs <= 300, server ts <= 400).',
  },
  'mod/max-function-lines': {
    category: 'modularity',
    description: 'Keep non-component functions <= 80 lines and React components <= 150 lines.',
  },
  'mod/max-complexity': {
    category: 'modularity',
    description: 'Keep cyclomatic complexity <= 15 (<= 20 for React components), including JSX expressions.',
  },
  'mod/max-nesting-depth': {
    category: 'modularity',
    description: 'Keep nested control-flow depth <= 4 (extract helpers or use early returns).',
  },
  'mod/max-view-hooks': {
    category: 'modularity',
    description: 'Keep stateful/effect/ref hook calls <= 8 per component; extract logic into focused hooks.',
  },
  'mod/max-component-props': {
    category: 'modularity',
    description: 'Keep top-level props <= 12 per React component (checked via TypeChecker and destructuring).',
  },
  'mod/max-params': {
    category: 'modularity',
    description: 'Keep non-component function parameter lists <= 6; group related arguments into an object.',
  },
  'mod/no-tiny-single-use-module': {
    category: 'modularity',
    description: 'Avoid trivial single-caller files under 15 non-trivial lines.',
  },
  'dup/no-copy-paste-blocks': {
    category: 'duplication',
    description: 'Extract duplicated token sequences (60+ normalized tokens, 10+ lines) into shared helpers.',
  },
  'dead/no-orphan-files': {
    category: 'dead-code',
    description: 'Remove non-entry source files with zero production or script importers.',
  },
  'dead/no-unused-exports': {
    category: 'dead-code',
    description: 'Remove unused runtime exports across src/, server/, scripts/, and tests.',
  },
  'ts/no-explicit-any': {
    category: 'type-safety',
    description: 'Avoid : any annotations and as any casts; use concrete types or unknown.',
  },
  'ts/no-double-cast': {
    category: 'type-safety',
    description: 'Avoid double casts via unknown/never (including parenthesized and angle-bracket assertions); narrow types properly with guards.',
  },
  'ts/no-floating-promises': {
    category: 'type-safety',
    description: 'Handle every Promise (await, void, .catch, or 2-arg .then), including logical and ternary expressions.',
  },
  'ts/no-misused-promises': {
    category: 'type-safety',
    description: 'Avoid always-Promise boolean conditions and async callbacks passed to .forEach(), setInterval(), setTimeout(), or addEventListener().',
  },
  'ts/no-silent-empty-catch': {
    category: 'type-safety',
    description: 'Handle errors or leave an explicit comment explaining why a catch block is empty.',
  },
  'ts/no-unexplained-disable': {
    category: 'type-safety',
    description: 'Rule-specific eslint-disable comments must include "-- <reason>" explaining the constraint.',
  },
  'ts/consistent-type-imports': {
    category: 'type-safety',
    description: 'Use import type for imports referenced only in TypeScript type positions.',
  },
  'meta/no-silent-disable': {
    category: 'meta',
    description: 'Blanket eslint-disable, arch-targeting disables, @ts-ignore/@ts-nocheck, and unexplained @ts-expect-error are banned.',
  },
  'meta/invalid-exception': {
    category: 'meta',
    description: 'arch-exception comments must be valid, justified, specific, line-scoped, and actively used.',
  },
  'meta/no-baseline-increase': {
    category: 'meta',
    description: 'arch-baseline.json may never increase existing rule counts, add entries under existing rules, or reappear after zero-debt deletion.',
  },
};

export const FILE_LEVEL_RULES = new Set([
  'mod/max-file-lines',
  'mod/no-tiny-single-use-module',
  'dead/no-orphan-files',
  'dup/no-copy-paste-blocks',
  'soc/no-circular-deps',
  'soc/no-pass-through-api-hook',
]);

export const PURE_UI_HOOK_FILES = new Set([
  'src/hooks/useBackToClose.ts',
  'src/hooks/useClickOutside.ts',
  'src/hooks/useDialogFocus.ts',
  'src/hooks/useDragScroll.ts',
  'src/hooks/useEscapeKey.ts',
  'src/hooks/useFeatures.ts',
  'src/hooks/useFullscreenContainer.ts',
  'src/hooks/useIsOpen.ts',
  'src/hooks/useMediaQuery.ts',
  'src/hooks/usePresence.ts',
  'src/hooks/useScrollEdges.ts',
  'src/hooks/useScrollLock.ts',
  'src/hooks/useSelectMenu.ts',
  'src/hooks/useStableObject.ts',
  'src/hooks/useSwipeToClose.ts',
  'src/hooks/useSwipeToOpen.ts',
]);

export const STATEFUL_HOOK_NAMES = new Set([
  'useState',
  'useReducer',
  'useEffect',
  'useLayoutEffect',
  'useCallback',
  'useMemo',
  'useRef',
]);

export const ENTRY_FILES = new Set([
  'src/main.tsx',
  'src/vite-env.d.ts',
  'server/index.ts',
  'server/types.ts',
  'server/version.ts',
  'scripts/arch-check/run.mjs',
]);

export const TOKEN_FILES = new Set([
  'src/components/ui/overlayClasses.ts',
  'src/components/ui/buttonClasses.ts',
  'scripts/arch-check/rules.mjs',
  'scripts/arch-check/patterns.mjs',
]);

export function isTestFile(rel) {
  return (
    rel.includes('/__tests__/') ||
    rel.startsWith('__tests__/') ||
    /\.test\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(rel)
  );
}
