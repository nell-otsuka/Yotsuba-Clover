export const THRESHOLDS = {
  maxTsxLines: 350,
  maxSrcTsLines: 300,
  maxServerTsLines: 400,
  maxViewHooks: 8,
  minTinyNonTriviaLines: 15,
  minCloneLines: 25,
  minExceptionReasonChars: 25,
  minExceptionReasonWords: 4,
};

export const RULES = {
  'ds/no-hardcoded-surface-hex': {
    category: 'design-system',
    description: 'Use shared surface tokens/components instead of hardcoded dark hex colors.',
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
    description: 'Use bg-accent text-accent-fg for active selections; avoid accent borders or grey active pills.',
  },
  'soc/ui-no-domain-imports': {
    category: 'soc',
    description: 'UI primitives in src/components/ui/ cannot import features, api clients, or domain hooks.',
  },
  'soc/view-no-direct-api': {
    category: 'soc',
    description: 'TSX components/views cannot runtime-import src/api/ directly; move calls into hooks.',
  },
  'soc/no-raw-fetch-outside-api': {
    category: 'soc',
    description: 'Frontend code outside src/api/ cannot call global fetch() directly.',
  },
  'soc/hooks-no-ui-imports': {
    category: 'soc',
    description: 'Hooks in src/hooks/ cannot runtime-import components or features.',
  },
  'soc/pure-layer-imports': {
    category: 'soc',
    description: 'src/utils/, src/types/, and src/api/ cannot runtime-import react, hooks, components, or features.',
  },
  'soc/routes-stay-thin': {
    category: 'soc',
    description: 'Server route handlers cannot import node:fs/fs or call fetch() directly.',
  },
  'soc/server-layer-boundaries': {
    category: 'soc',
    description: 'Server stores cannot import routes; server utils cannot import routes, services, or stores.',
  },
  'mod/max-file-lines': {
    category: 'modularity',
    description: 'Keep files below category line caps (tsx <= 350, src ts <= 300, server ts <= 400).',
  },
  'mod/max-view-hooks': {
    category: 'modularity',
    description: 'Keep stateful/effect hook calls <= 8 per component; extract logic into focused hooks.',
  },
  'mod/no-tiny-single-use-module': {
    category: 'modularity',
    description: 'Avoid trivial single-caller files under 15 non-trivial lines.',
  },
  'dup/no-copy-paste-blocks': {
    category: 'duplication',
    description: 'Extract duplicated blocks of 25+ normalized non-trivial lines into shared helpers/components.',
  },
  'dead/no-orphan-files': {
    category: 'dead-code',
    description: 'Remove non-entry source files with zero production or script importers.',
  },
  'dead/no-unused-exports': {
    category: 'dead-code',
    description: 'Remove unused runtime exports across src/, server/, scripts/, and tests.',
  },
  'meta/no-silent-disable': {
    category: 'meta',
    description: 'Blanket eslint-disable comments and disables targeting arch rules are banned.',
  },
  'meta/invalid-exception': {
    category: 'meta',
    description: 'arch-exception comments must be valid, justified, specific, and actively used.',
  },
};

export const FILE_LEVEL_RULES = new Set([
  'mod/max-file-lines',
  'mod/no-tiny-single-use-module',
  'dead/no-orphan-files',
  'dup/no-copy-paste-blocks',
]);

export const DOMAIN_HOOK_NAMES = new Set([
  'useLibrary',
  'useAccounts',
  'useDownloads',
  'useSyncplay',
  'usePlayer',
  'useRouter',
  'useReleaseSearch',
  'useSystemState',
  'useAniListSync',
]);

export const STATEFUL_HOOK_NAMES = new Set([
  'useState',
  'useReducer',
  'useEffect',
  'useLayoutEffect',
  'useCallback',
  'useMemo',
]);

export const ENTRY_FILES = new Set([
  'src/main.tsx',
  'src/vite-env.d.ts',
  'server/index.ts',
  'server/types.ts',
  'server/version.ts',
]);

export const TOKEN_FILES = new Set([
  'src/components/ui/overlayClasses.ts',
  'src/components/ui/buttonClasses.ts',
  'src/components/ui/tokens.ts',
]);

export const HARDCODED_SURFACE_HEX_RE = /#(?:08080b|0e0e13|111117|0a0a0f|09090b|18181b|14141b)\b/i;
export const RAW_OVERLAY_BG_RE = /bg-black\/(?:60|70|75|80|\[0?\.[678]\d*\])/;
export const BACKDROP_BLUR_RE = /\bbackdrop-blur(?:-[a-z0-9[\].]+)?\b/;
export const INVENTED_SELECTION_RE = /\bborder-\[var\(--accent\)\](?:\/\d+)?|\bborder-accent\b|bg-white\/\[0\.12\]/;

export const BOILERPLATE_EXACT_RE =
  /^(?:todo|fixme|fix later|temporary|temp|legacy|needed|workaround|just for now|hack|wip|tbd|placeholder|ignore|not needed|keep as is|later)\b/i;
export const BOILERPLATE_CONTAINS_RE = /\b(?:todo|fixme|wip|tbd|placeholder|just for now)\b/i;

export function isTestFile(rel) {
  return (
    rel.includes('/__tests__/') ||
    rel.startsWith('__tests__/') ||
    /\.test\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(rel)
  );
}
