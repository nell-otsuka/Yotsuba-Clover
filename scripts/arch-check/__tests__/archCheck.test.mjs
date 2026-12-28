import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeProject } from '../analyzers.mjs';
import {
  BASELINE_FILENAME,
  compareBaselineObjects,
  compareWithBaseline,
  initBaseline,
  ratchetBaseline,
} from '../baseline.mjs';

const tempDirs = [];

function createFixture(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yc-arch-v3-'));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe('arch-check v3 analyzers', () => {
  it('enforces design-system rules, narrow token exemptions, and CSS checks', () => {
    const dir = createFixture({
      'src/main.tsx': "import './features/Page';\nimport './components/ui/buttonClasses';\nimport './components/ui/BadUi';\n",
      'src/components/ui/buttonClasses.ts': "export const TOKEN = 'bg-[#12121a]';\n",
      'src/components/ui/BadUi.tsx': `
export function BadUi() {
  return <div className="bg-[#12121a] text-purple-500 border-accent bg-white/[0.12] z-[60]" />;
}
`,
      'src/features/Page.tsx': `
import { useSwipeToClose } from '../hooks/useSwipeToClose';
export function Page() {
  useSwipeToClose();
  const go = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  const cleaned = 'a · b'.replaceAll(' · ', ', ');
  return (
    <div style={{ color: 'rgba(1, 2, 3, 0.5)' }} className="bg-[#12121a] text-pink-500 bg-purple-400 focus-within:flex transition-all active:scale-95 cursor-pointer z-[999]">
      <div className="fixed inset-0 bg-black/75" />
      <select><option>Bad</option></select>
      <dialog open />
      <span>One · Two</span>
      <span>{'|'}</span>
      <span onClick={go}>{cleaned}</span>
    </div>
  );
}
`,
      'src/index.css': `
:root {
  --bg-obsidian: #08080b;
}
.good-cue::cue {
  color: #ffffff;
}
.bad-box:focus-within {
  color: #ff00aa;
  transition: all 200ms;
}
`,
    });

    const { violations } = analyzeProject(dir);
    const rulesFor = (file) => violations.filter((v) => v.file === file && v.rule.startsWith('ds/')).map((v) => v.rule);

    expect(rulesFor('src/components/ui/buttonClasses.ts')).toEqual([]);
    expect(rulesFor('src/components/ui/BadUi.tsx')).toEqual(
      expect.arrayContaining([
        'ds/no-arbitrary-hex-color',
        'ds/no-hardcoded-brand-palette',
        'ds/no-invented-selection-styles',
        'ds/no-arbitrary-z-index',
      ])
    );
    expect(rulesFor('src/features/Page.tsx')).toEqual(
      expect.arrayContaining([
        'ds/no-arbitrary-hex-color',
        'ds/no-hardcoded-brand-palette',
        'ds/no-raw-overlay-backdrop',
        'ds/no-raw-select-or-dialog',
        'ds/no-focus-within-hover-lock',
        'ds/no-layout-shift-transitions',
        'ds/no-inline-cursor-pointer',
        'ds/no-arbitrary-z-index',
        'ds/no-smooth-page-scroll',
        'ds/swipe-only-on-sheets',
        'ds/no-inline-meta-separators',
      ])
    );
    expect(rulesFor('src/features/Page.tsx').filter((r) => r === 'ds/no-inline-meta-separators')).toHaveLength(2);
    expect(rulesFor('src/index.css')).toEqual(
      expect.arrayContaining([
        'ds/no-focus-within-hover-lock',
        'ds/no-layout-shift-transitions',
        'ds/no-arbitrary-hex-color',
      ])
    );
    expect(rulesFor('src/index.css').filter((r) => r === 'ds/no-arbitrary-hex-color')).toHaveLength(1);
  });

  it('enforces App.tsx, components->features, dynamic imports, re-exports, server layering, and runtime isolation', () => {
    const dir = createFixture({
      'src/main.tsx': [
        "import './App';",
        "import './components/modals/BadModal';",
        "import './components/ui/BadUi';",
        "import './features/watch/View';",
        "import './hooks/useBad';",
        "import './utils/badUtil';",
        "import './cycle/a';",
      ].join('\n'),
      'src/api/client.ts': 'export type ApiItem = { id: string };\nexport const apiGet = () => 1;\n',
      'src/features/settings/index.ts': "export { publicSetting } from './public';\n",
      'src/features/settings/public.ts': 'export const publicSetting = 1;\n',
      'src/features/settings/internal.ts': 'export type HiddenType = string;\nexport const secret = 2;\n',
      'src/hooks/useLibrary.ts': 'export const useLibrary = () => 1;\n',
      'src/App.tsx': "import { apiGet } from './api/client';\nexport function App() { return apiGet(); }\n",
      'src/components/modals/BadModal.tsx': [
        "export { secret } from '../../features/settings/internal';",
        'export const loadFeat = () => import("../../features/settings/index");',
      ].join('\n'),
      'src/components/ui/BadUi.tsx': [
        "import { apiGet } from '../../api/client';",
        "import { useLibrary } from '../../hooks/useLibrary';",
        "import fs from 'node:fs';",
        'export function BadUi() { return [apiGet(), useLibrary(), fs]; }',
      ].join('\n'),
      'src/features/watch/View.tsx': [
        "import type { ApiItem } from '../../api/client';",
        "import { apiGet } from '../../api/client';",
        "import type { HiddenType } from '../settings/internal';",
        "import { secret } from '../settings/internal';",
        "import { publicSetting } from '../settings/index';",
        'export function View(_x: ApiItem, _y: HiddenType) { fetch("/x"); return [apiGet(), secret, publicSetting]; }',
      ].join('\n'),
      'src/hooks/useBad.ts': "import { publicSetting } from '../features/settings/index';\nexport const useBad = () => publicSetting;\n",
      'src/utils/badUtil.ts': "import { useState } from 'react';\nexport const badUtil = () => useState;\n",
      'src/cycle/a.ts': "import { b } from './b';\nexport const a = () => b;\n",
      'src/cycle/b.ts': "import { a } from './a';\nexport const b = () => a;\n",
      'server/index.ts': [
        "import './routes/badRoute';",
        "import './routes/otherRoute';",
        "import './services/svc';",
        "import './store/badStore';",
        "import './utils/badUtil';",
      ].join('\n'),
      'server/routes/otherRoute.ts': 'export const otherRoute = () => 1;\n',
      'server/routes/badRoute.ts': [
        "import fs from 'node:fs';",
        "import { otherRoute } from './otherRoute';",
        'export const badRoute = () => { fs.existsSync("."); void otherRoute; return fetch("http://example.com"); };',
      ].join('\n'),
      'server/services/svc.ts': [
        "import { badRoute } from '../routes/badRoute';",
        'export const svc = () => (typeof window === "undefined" ? badRoute() : 0);',
      ].join('\n'),
      'server/store/badStore.ts': "import { badRoute } from '../routes/badRoute';\nexport const badStore = () => badRoute;\n",
      'server/utils/badUtil.ts': "import { svc } from '../services/svc';\nexport const badServerUtil = () => svc;\n",
    });

    const { violations } = analyzeProject(dir);
    const has = (file, rule) => violations.some((v) => v.file === file && v.rule === rule);

    expect(has('src/App.tsx', 'soc/view-no-direct-api')).toBe(true);
    expect(
      violations.filter((v) => v.file === 'src/components/modals/BadModal.tsx' && v.rule === 'soc/components-no-feature-imports')
    ).toHaveLength(2);
    expect(has('src/components/ui/BadUi.tsx', 'soc/ui-no-domain-imports')).toBe(true);
    expect(has('src/components/ui/BadUi.tsx', 'soc/no-cross-runtime-imports')).toBe(true);
    expect(has('src/features/watch/View.tsx', 'soc/view-no-direct-api')).toBe(true);
    expect(
      violations.filter((v) => v.file === 'src/features/watch/View.tsx' && v.rule === 'soc/no-cross-feature-internals')
    ).toHaveLength(1);
    expect(has('src/features/watch/View.tsx', 'soc/no-raw-fetch-outside-api')).toBe(true);
    expect(has('src/hooks/useBad.ts', 'soc/hooks-no-ui-imports')).toBe(true);
    expect(has('src/utils/badUtil.ts', 'soc/pure-layer-imports')).toBe(true);
    expect(has('src/cycle/a.ts', 'soc/no-circular-deps')).toBe(true);
    expect(has('server/routes/badRoute.ts', 'soc/routes-stay-thin')).toBe(true);
    expect(has('server/routes/badRoute.ts', 'soc/server-layer-boundaries')).toBe(true);
    expect(has('server/services/svc.ts', 'soc/server-layer-boundaries')).toBe(true);
    expect(has('server/services/svc.ts', 'soc/no-cross-runtime-imports')).toBe(true);
    expect(has('server/store/badStore.ts', 'soc/server-layer-boundaries')).toBe(true);
    expect(has('server/utils/badUtil.ts', 'soc/server-layer-boundaries')).toBe(true);
  });

  it('enforces TypeChecker props, memo components, JSX complexity, params cap, nesting, hooks, and tiny modules', () => {
    const longFnBody = Array.from({ length: 82 }, (_, i) => `  const v${i} = ${i};`).join('\n');
    const dir = createFixture({
      'src/main.tsx': [
        "import './metrics';",
        "import './PropsView';",
        "import './MemoView';",
        "import './JsxComplex';",
        "import './tinyOne';",
        "import './sharedTiny';",
        "import './consumer';",
      ].join('\n'),
      'src/consumer.ts': "import { shared } from './sharedTiny';\nexport const c = () => shared;\n",
      'src/tinyOne.ts': 'export const onlyOne = 1;\n',
      'src/sharedTiny.ts': 'export const shared = 2;\n',
      'src/metrics.ts': `
export function manyParams(a: number, b: number, c: number, d: number, e: number, f: number, g: number) {
  return a + b + c + d + e + f + g;
}
export function longFn() {
${longFnBody}
  return v0;
}
export function deepFn(a: boolean, b: boolean, c: boolean, d: boolean, e: boolean) {
  if (a) { if (b) { if (c) { if (d) { if (e) { return 1; } } } } }
  return 0;
}
`,
      'src/PropsView.tsx': `
interface BigProps {
  p1: number; p2: number; p3: number; p4: number; p5: number; p6: number; p7: number;
  p8: number; p9: number; p10: number; p11: number; p12: number; p13: number;
}
export function PropsView(props: BigProps) {
  return <div>{props.p1}</div>;
}
`,
      'src/MemoView.tsx': `
declare function memo<T>(fn: T): T;
declare function useState(v: number): [number, () => void];
declare function useRef(v: number): { current: number };
export const MemoView = memo(() => {
  const s1 = useState(0); const s2 = useState(0); const s3 = useState(0);
  const s4 = useState(0); const s5 = useState(0); const s6 = useState(0);
  const s7 = useState(0); const s8 = useState(0); const r1 = useRef(0);
  return [s1, s2, s3, s4, s5, s6, s7, s8, r1];
});
`,
      'src/JsxComplex.tsx': `
export function JsxComplex(x: { v: number }) {
  return (
    <div>
      {x.v === 1 ? '1' : x.v === 2 ? '2' : x.v === 3 ? '3' : x.v === 4 ? '4' : x.v === 5 ? '5' :
       x.v === 6 ? '6' : x.v === 7 ? '7' : x.v === 8 ? '8' : x.v === 9 ? '9' : x.v === 10 ? '10' :
       x.v === 11 ? '11' : x.v === 12 ? '12' : x.v === 13 ? '13' : x.v === 14 ? '14' : x.v === 15 ? '15' :
       x.v === 16 ? '16' : x.v === 17 ? '17' : x.v === 18 ? '18' : x.v === 19 ? '19' : x.v === 20 ? '20' : 'end'}
    </div>
  );
}
`,
    });

    const { violations } = analyzeProject(dir);
    const has = (file, rule) => violations.some((v) => v.file === file && v.rule === rule);

    expect(has('src/metrics.ts', 'mod/max-params')).toBe(true);
    expect(has('src/metrics.ts', 'mod/max-function-lines')).toBe(true);
    expect(has('src/metrics.ts', 'mod/max-nesting-depth')).toBe(true);
    expect(has('src/PropsView.tsx', 'mod/max-component-props')).toBe(true);
    expect(has('src/MemoView.tsx', 'mod/max-view-hooks')).toBe(true);
    expect(has('src/JsxComplex.tsx', 'mod/max-complexity')).toBe(true);
    expect(has('src/tinyOne.ts', 'mod/no-tiny-single-use-module')).toBe(true);
    expect(has('src/sharedTiny.ts', 'mod/no-tiny-single-use-module')).toBe(false);
  });

  it('detects identifier-renamed token clones across files', () => {
    const body = (prefix) => `
  const ${prefix}A = items.filter((entry) => entry.active && entry.score > 10);
  const ${prefix}B = ${prefix}A.map((entry) => entry.value * 2 + 1);
  const ${prefix}C = ${prefix}B.reduce((acc, num) => acc + num, 0);
  if (${prefix}C > 100) {
    return { status: 'high', total: ${prefix}C, count: ${prefix}B.length };
  }
  if (${prefix}C > 50) {
    return { status: 'mid', total: ${prefix}C, count: ${prefix}B.length };
  }
  if (${prefix}C > 10) {
    return { status: 'low', total: ${prefix}C, count: ${prefix}B.length };
  }
  return { status: 'empty', total: 0, count: 0 };
`;
    const dir = createFixture({
      'src/main.tsx': "import './a';\nimport './b';\n",
      'src/a.ts': `export function alpha(items: any[]) {${body('first')}}\n`,
      'src/b.ts': `export function beta(items: any[]) {${body('second')}}\n`,
    });

    const { violations } = analyzeProject(dir);
    expect(violations.some((v) => v.rule === 'dup/no-copy-paste-blocks' && v.file === 'src/b.ts')).toBe(true);
  });

  it('enforces floating promises (including logical), misused promises, empty catches, and type rules', () => {
    const dir = createFixture({
      'src/main.tsx': "import './types';\nimport './bad';\n",
      'src/types.ts': 'export interface Item { id: string }\nexport const value = 1;\n',
      'src/bad.ts': `
import { Item } from './types';
import { value } from './types';

async function work(): Promise<void> {}

export async function demo(input: any, flag: boolean, list: number[]): Promise<Item> {
  work();
  flag && work();
  if (work()) { return input; }
  list.forEach(async () => { await work(); });
  try { await work(); } catch {}
  try { await work(); } catch { /* intentional fallback */ }
  await work();
  void work();
  work().catch(() => {});
  work().then(() => {}, () => {});
  const casted = input as unknown as Item;
  void value;
  return casted;
}
`,
    });

    const { violations } = analyzeProject(dir);
    const rules = violations.filter((v) => v.file === 'src/bad.ts').map((v) => v.rule);
    expect(rules).toContain('ts/no-explicit-any');
    expect(rules).toContain('ts/no-double-cast');
    expect(rules.filter((r) => r === 'ts/no-floating-promises')).toHaveLength(2);
    expect(rules.filter((r) => r === 'ts/no-misused-promises')).toHaveLength(2);
    expect(rules.filter((r) => r === 'ts/no-silent-empty-catch')).toHaveLength(1);
    expect(rules.filter((r) => r === 'ts/consistent-type-imports')).toHaveLength(1);
  });

  it('enforces exact-line exceptions, explained disables, and @ts-expect-error justification', () => {
    const dir = createFixture({
      'src/main.tsx': "import './good';\nimport './blanket';\nimport './bad';\nimport './stale';\n",
      'src/good.ts': [
        '// arch-exception(soc/no-raw-fetch-outside-api): Legacy stream beacon requires keepalive fetch before page unload.',
        'export const send = () => fetch("/beacon", { keepalive: true });',
        '// eslint-disable-next-line react-hooks/exhaustive-deps -- Only run initialization once on mount.',
        '// @ts-expect-error Upstream type omits custom event field here.',
        'export const ok = 1;',
      ].join('\n'),
      'src/blanket.ts': [
        '// arch-exception(soc/no-raw-fetch-outside-api): Attempting to silence every fetch in this whole file from line one.',
        'export const spacer = 1;',
        'export const line3 = 3;',
        'export const line4 = 4;',
        'export const line5 = 5;',
        'export const line6 = 6;',
        'export const line7 = 7;',
        'export const line8 = 8;',
        'export const line9 = 9;',
        'export const line10 = 10;',
        'export const line11 = 11;',
        'export const line12 = 12;',
        'export const line13 = 13;',
        'export const line14 = 14;',
        'export const line15 = 15;',
        'export const line16 = 16;',
        'export const bad = () => fetch("/x");',
      ].join('\n'),
      'src/bad.ts': [
        '// @ts-ignore',
        '// @ts-nocheck',
        '// @ts-expect-error',
        '// eslint-disable',
        '// eslint-disable-next-line ts/no-explicit-any',
        '// eslint-disable-next-line react-hooks/exhaustive-deps',
        '// arch-exception(ds/*): Wildcards must never be allowed in exceptions.',
        '// arch-exception(soc/no-raw-fetch-outside-api): TODO remove this later once rewritten',
        'export const x = () => { const a = 1; void a; // @ts-ignore\n};',
      ].join('\n'),
      'src/stale.ts': [
        '// arch-exception(soc/no-raw-fetch-outside-api): Valid explanation without any matching violation present.',
        'export const clean = 2;',
      ].join('\n'),
    });

    const { violations, metaErrors, activeExceptions } = analyzeProject(dir);
    expect(violations.some((v) => v.file === 'src/good.ts' && v.rule === 'soc/no-raw-fetch-outside-api')).toBe(false);
    expect(activeExceptions).toHaveLength(3);
    expect(violations.some((v) => v.file === 'src/blanket.ts' && v.rule === 'soc/no-raw-fetch-outside-api')).toBe(true);
    expect(metaErrors.some((e) => e.file === 'src/blanket.ts' && e.rule === 'meta/invalid-exception')).toBe(true);
    expect(violations.some((v) => v.file === 'src/bad.ts' && v.rule === 'ts/no-unexplained-disable')).toBe(true);
    expect(metaErrors.filter((e) => e.file === 'src/bad.ts' && e.rule === 'meta/no-silent-disable')).toHaveLength(6);
    expect(metaErrors.filter((e) => e.file === 'src/bad.ts' && e.rule === 'meta/invalid-exception')).toHaveLength(2);
    expect(metaErrors.some((e) => e.file === 'src/stale.ts' && e.rule === 'meta/invalid-exception')).toBe(true);
  });

  it('guards baseline v2 against tampering and ratchets strictly downward to zero debt', () => {
    const baseV2 = {
      version: 2,
      rules: ['soc/no-raw-fetch-outside-api'],
      counts: { 'src/a.ts': { 'soc/no-raw-fetch-outside-api': 2 } },
    };
    const bumped = { ...baseV2, counts: { 'src/a.ts': { 'soc/no-raw-fetch-outside-api': 3 } } };
    const newFile = { ...baseV2, counts: { ...baseV2.counts, 'src/b.ts': { 'soc/no-raw-fetch-outside-api': 1 } } };
    const newRule = {
      version: 2,
      rules: ['soc/no-raw-fetch-outside-api', 'mod/max-params'],
      counts: { 'src/a.ts': { 'soc/no-raw-fetch-outside-api': 2, 'mod/max-params': 1 } },
    };
    const shrunk = { ...baseV2, counts: { 'src/a.ts': { 'soc/no-raw-fetch-outside-api': 1 } } };

    expect(compareBaselineObjects(baseV2, bumped)).toHaveLength(1);
    expect(compareBaselineObjects(baseV2, newFile)).toHaveLength(1);
    expect(compareBaselineObjects(baseV2, { version: 1, counts: baseV2.counts })).toHaveLength(1);
    expect(compareBaselineObjects(null, baseV2, true)).toHaveLength(1);
    expect(compareBaselineObjects(baseV2, newRule)).toEqual([]);
    expect(compareBaselineObjects(baseV2, shrunk)).toEqual([]);

    const dir = createFixture({});
    const initial = [
      { file: 'src/a.ts', line: 1, rule: 'soc/no-raw-fetch-outside-api', message: 'm1' },
      { file: 'src/a.ts', line: 2, rule: 'soc/no-raw-fetch-outside-api', message: 'm2' },
    ];
    expect(initBaseline(dir, initial)).toEqual({ deleted: false, total: 2 });
    const written = JSON.parse(fs.readFileSync(path.join(dir, BASELINE_FILENAME), 'utf8'));
    expect(written.version).toBe(2);
    expect(Array.isArray(written.rules)).toBe(true);
    expect(() => initBaseline(dir, initial)).toThrow(/already exists/);
    expect(compareWithBaseline(dir, initial)).toMatchObject({ added: [], stale: [], totalActual: 2 });

    const increased = [...initial, { file: 'src/b.ts', line: 1, rule: 'soc/no-raw-fetch-outside-api', message: 'm3' }];
    expect(compareWithBaseline(dir, increased).added).toHaveLength(1);
    expect(() => ratchetBaseline(dir, increased)).toThrow(/Refusing to ratchet upward/);

    expect(ratchetBaseline(dir, [initial[0]])).toMatchObject({ deleted: false, total: 1, previous: 2 });
    expect(ratchetBaseline(dir, [])).toMatchObject({ deleted: true, total: 0, previous: 1 });
    expect(fs.existsSync(path.join(dir, BASELINE_FILENAME))).toBe(false);
    expect(compareWithBaseline(dir, [initial[0]]).added).toHaveLength(1);
  });

  it('closes SoC loopholes for src/app/, UI .ts helpers, pure-UI-hook allowlist, and pass-through API hooks', () => {
    const dir = createFixture({
      'src/main.tsx': [
        "import './app/AppShell';",
        "import './app/appHelper';",
        "import './features/home/helper';",
        "import './components/ui/GoodUi';",
        "import './components/ui/BadUiNamed';",
        "import './components/ui/BadUiDefault';",
        "import './components/ui/BadUiNamespace';",
        "import './hooks/useAppImporter';",
        "import './hooks/usePassThrough';",
        "import './hooks/useRealApiHook';",
        "import './utils/badAppUtil';",
      ].join('\n'),
      'src/api/client.ts': 'export const apiGet = () => 1;\n',
      'src/app/AppShell.tsx': "import { apiGet } from '../api/client';\nexport function AppShell() { return apiGet(); }\n",
      'src/app/appHelper.ts': "import { apiGet } from '../api/client';\nexport const appHelper = () => apiGet();\n",
      'src/features/home/helper.ts': "import { apiGet } from '../../api/client';\nexport const homeHelper = () => apiGet();\n",
      'src/hooks/useDialogFocus.ts': 'export const useDialogFocus = () => 1;\n',
      'src/hooks/useCustomDomain.ts': 'export const useCustomDomain = () => 1;\nexport default useCustomDomain;\n',
      'src/components/ui/GoodUi.tsx': "import { useDialogFocus } from '../../hooks/useDialogFocus';\nexport function GoodUi() { return useDialogFocus(); }\n",
      'src/components/ui/BadUiNamed.tsx': "import { useCustomDomain } from '../../hooks/useCustomDomain';\nexport function BadUiNamed() { return useCustomDomain(); }\n",
      'src/components/ui/BadUiDefault.tsx': "import useCustomDomain from '../../hooks/useCustomDomain';\nexport function BadUiDefault() { return useCustomDomain(); }\n",
      'src/components/ui/BadUiNamespace.tsx': "import * as domainHooks from '../../hooks/useCustomDomain';\nexport function BadUiNamespace() { return domainHooks.useCustomDomain(); }\n",
      'src/hooks/useAppImporter.ts': "import { appHelper } from '../app/appHelper';\nexport const useAppImporter = () => appHelper();\n",
      'src/utils/badAppUtil.ts': "import { appHelper } from '../app/appHelper';\nexport const badAppUtil = () => appHelper();\n",
      'src/hooks/usePassThrough.ts': "import { apiGet } from '../api/client';\nexport const usePassThrough = () => apiGet();\n",
      'src/hooks/useRealApiHook.ts': [
        "import { apiGet } from '../api/client';",
        'declare function useState<T>(v: T): [T, (next: T) => void];',
        'export function useRealApiHook() { const [v] = useState(0); return v + apiGet(); }',
      ].join('\n'),
    });

    const { violations } = analyzeProject(dir);
    const has = (file, rule) => violations.some((v) => v.file === file && v.rule === rule);

    expect(has('src/app/AppShell.tsx', 'soc/view-no-direct-api')).toBe(true);
    expect(has('src/app/appHelper.ts', 'soc/view-no-direct-api')).toBe(true);
    expect(has('src/features/home/helper.ts', 'soc/view-no-direct-api')).toBe(true);
    expect(has('src/hooks/useAppImporter.ts', 'soc/hooks-no-ui-imports')).toBe(true);
    expect(has('src/utils/badAppUtil.ts', 'soc/pure-layer-imports')).toBe(true);
    expect(has('src/components/ui/GoodUi.tsx', 'soc/ui-no-domain-imports')).toBe(false);
    expect(has('src/components/ui/BadUiNamed.tsx', 'soc/ui-no-domain-imports')).toBe(true);
    expect(has('src/components/ui/BadUiDefault.tsx', 'soc/ui-no-domain-imports')).toBe(true);
    expect(has('src/components/ui/BadUiNamespace.tsx', 'soc/ui-no-domain-imports')).toBe(true);
    expect(has('src/hooks/usePassThrough.ts', 'soc/no-pass-through-api-hook')).toBe(true);
    expect(has('src/hooks/useRealApiHook.ts', 'soc/no-pass-through-api-hook')).toBe(false);
  });

  it('catches _rgba shadow classes, inline style hex and zIndex >= 100, and raw CSS rgb/hsl/oklch', () => {
    const dir = createFixture({
      'src/main.tsx': "import './utils/tokens';\nimport './features/Styled';\n",
      'src/utils/tokens.ts': "export const ACCENT_HEX = '#123456';\n",
      'src/features/Styled.tsx': `
export function Styled() {
  return (
    <div
      className="shadow-[0_14px_34px_-10px_rgba(0,0,0,0.9)]"
      style={{ border: '1px solid #ff00aa', zIndex: 120 }}
    />
  );
}
`,
      'src/index.css': `
@theme {
  --shadow-popover: 0 14px 34px -10px rgba(0, 0, 0, 0.9);
}
:root {
  --surface: rgba(255, 255, 255, 0.05);
}
.bad-rgba {
  background: rgba(10, 20, 30, 0.5);
  color: oklch(0.7 0.1 200);
}
`,
    });

    const { violations } = analyzeProject(dir);
    const rulesFor = (file) => violations.filter((v) => v.file === file && v.rule.startsWith('ds/')).map((v) => v.rule);

    expect(rulesFor('src/utils/tokens.ts')).toEqual([]);
    expect(rulesFor('src/features/Styled.tsx').filter((r) => r === 'ds/no-arbitrary-hex-color')).toHaveLength(2);
    expect(rulesFor('src/features/Styled.tsx')).toContain('ds/no-arbitrary-z-index');
    expect(rulesFor('src/index.css').filter((r) => r === 'ds/no-arbitrary-hex-color')).toHaveLength(2);
  });

  it('hardens double casts, ternary floating promises, timer/listener misused promises, default-export components, and thin routes', () => {
    const dir = createFixture({
      'src/main.tsx': "import './hardened';\nimport './DefaultView';\n",
      'src/hardened.ts': `
async function work(): Promise<void> {}
declare const el: { addEventListener: (ev: string, cb: () => void) => void };

export function demo(input: string, flag: boolean) {
  const a = (input as unknown) as number;
  const b = input as never as number;
  const c = <number><unknown>input;
  flag ? work() : work();
  flag ? void work() : work();
  setInterval(async () => { await work(); }, 100);
  setTimeout(async () => { await work(); }, 100);
  el.addEventListener('click', async () => { await work(); });
  return [a, b, c];
}
`,
      'src/DefaultView.tsx': `
declare function useState(v: number): [number, () => void];
export default () => {
  const s1 = useState(0); const s2 = useState(0); const s3 = useState(0);
  const s4 = useState(0); const s5 = useState(0); const s6 = useState(0);
  const s7 = useState(0); const s8 = useState(0); const s9 = useState(0);
  return <div>{[s1, s2, s3, s4, s5, s6, s7, s8, s9].length}</div>;
};
`,
      'server/index.ts': "import './routes/thinCheck';\n",
      'server/routes/thinCheck.ts': [
        "import cp from 'node:child_process';",
        "import http from 'http';",
        "import https from 'node:https';",
        'export const thinCheck = () => [cp, http, https];',
      ].join('\n'),
    });

    const { violations } = analyzeProject(dir);
    const rulesFor = (file) => violations.filter((v) => v.file === file).map((v) => v.rule);

    expect(rulesFor('src/hardened.ts').filter((r) => r === 'ts/no-double-cast')).toHaveLength(3);
    expect(rulesFor('src/hardened.ts').filter((r) => r === 'ts/no-floating-promises')).toHaveLength(3);
    expect(rulesFor('src/hardened.ts').filter((r) => r === 'ts/no-misused-promises')).toHaveLength(3);
    expect(rulesFor('src/DefaultView.tsx')).toContain('mod/max-view-hooks');
    expect(rulesFor('server/routes/thinCheck.ts').filter((r) => r === 'soc/routes-stay-thin')).toHaveLength(3);
  });

  it('enforces JSX expression directives, else/else-if nesting depth, and single-line CSS segments', () => {
    const dir = createFixture({
      'src/main.tsx': "import './JsxDirectives';\nimport './ElseNesting';\n",
      'src/JsxDirectives.tsx': `
export function JsxDirectives() {
  return (
    <div>
      {/* eslint-disable */}
      {/* @ts-ignore */}
      {/* arch-exception(ds/no-arbitrary-hex-color): brand swatch preview requires literal hex token value */}
      <span className="bg-[#12121a]" />
    </div>
  );
}
`,
      'src/ElseNesting.ts': `
export function deepElse(a: boolean, b: boolean, c: boolean, d: boolean, e: boolean) {
  if (a) {
    return 1;
  } else {
    if (b) {
      if (c) {
        if (d) {
          if (e) {
            return 2;
          }
        }
      }
    }
  }
  return 0;
}

export function deepElseIf(a: boolean, b: boolean, c: boolean, d: boolean, e: boolean) {
  if (a) {
    return 1;
  } else if (b) {
    if (c) {
      if (d) {
        if (e) {
          if (a) {
            return 2;
          }
        }
      }
    }
  }
  return 0;
}

export function flatElseIfChain(x: number) {
  if (x === 1) return 1;
  else if (x === 2) return 2;
  else if (x === 3) return 3;
  else if (x === 4) return 4;
  else if (x === 5) return 5;
  else return 0;
}
`,
      'src/index.css': [
        ':root { --brand: #ff0000; }',
        '.card { color: #ff0000; } :root {',
        '  --ok: rgba(1, 2, 3, 0.5);',
        '}',
        ':root { --a: rgba(1, 2, 3, 0.5); } .bad { color: rgba(1, 2, 3, 0.5); }',
      ].join('\n'),
    });

    const { violations, metaErrors, activeExceptions } = analyzeProject(dir);
    const jsxMeta = metaErrors.filter((m) => m.file === 'src/JsxDirectives.tsx');
    expect(jsxMeta.filter((m) => m.rule === 'meta/no-silent-disable')).toHaveLength(2);
    expect(
      violations.filter((v) => v.file === 'src/JsxDirectives.tsx' && v.rule === 'ds/no-arbitrary-hex-color')
    ).toEqual([]);
    expect(
      activeExceptions.some(
        (ex) => ex.file === 'src/JsxDirectives.tsx' && ex.rule === 'ds/no-arbitrary-hex-color'
      )
    ).toBe(true);

    const nestingViolations = violations.filter(
      (v) => v.file === 'src/ElseNesting.ts' && v.rule === 'mod/max-nesting-depth'
    );
    expect(nestingViolations).toHaveLength(2);
    expect(nestingViolations.map((v) => v.message)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('"deepElse"'),
        expect.stringContaining('"deepElseIf"'),
      ])
    );

    const cssColorViolations = violations.filter(
      (v) => v.file === 'src/index.css' && v.rule === 'ds/no-arbitrary-hex-color'
    );
    expect(cssColorViolations).toHaveLength(2);
    expect(cssColorViolations.map((v) => v.line)).toEqual([2, 5]);
  });
});
