import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeProject } from '../analyzers.mjs';
import {
  BASELINE_FILENAME,
  compareWithBaseline,
  initBaseline,
  ratchetBaseline,
} from '../baseline.mjs';

const tempDirs = [];

function createFixture(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yc-arch-'));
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

describe('arch-check analyzers', () => {
  it('enforces design-system rules outside src/components/ui and allows them inside', () => {
    const dir = createFixture({
      'src/main.tsx': "import './features/Page';\nimport './components/ui/Box';\n",
      'src/components/ui/Box.tsx': `
export function Box() {
  return (
    <div className="bg-[#0e0e13] border-accent bg-white/[0.12]">
      <div className="bg-black/75 backdrop-blur-md" />
      <select><option>Ok</option></select>
      <dialog open />
    </div>
  );
}
`,
      'src/features/Page.tsx': `
export function Page() {
  return (
    <div className="bg-[#0e0e13] border-accent bg-white/[0.12]">
      <div className="bg-black/75 backdrop-blur-md" />
      <select><option>Bad</option></select>
      <dialog open />
    </div>
  );
}
`,
    });

    const { violations } = analyzeProject(dir);
    const dsRulesFor = (file) =>
      violations.filter((v) => v.file === file && v.rule.startsWith('ds/')).map((v) => v.rule);
    expect(dsRulesFor('src/components/ui/Box.tsx')).toEqual([]);
    expect(dsRulesFor('src/features/Page.tsx')).toEqual(
      expect.arrayContaining([
        'ds/no-hardcoded-surface-hex',
        'ds/no-invented-selection-styles',
        'ds/no-raw-overlay-backdrop',
        'ds/no-raw-select-or-dialog',
      ])
    );
    expect(
      dsRulesFor('src/features/Page.tsx').filter((r) => r === 'ds/no-raw-select-or-dialog')
    ).toHaveLength(2);
  });

  it('enforces frontend and server separation-of-concerns boundaries while allowing type imports', () => {
    const dir = createFixture({
      'src/main.tsx': [
        "import './components/ui/BadUi';",
        "import './features/View';",
        "import './hooks/useBad';",
        "import './utils/badUtil';",
      ].join('\n'),
      'src/api/client.ts': 'export type ApiItem = { id: string };\nexport const apiGet = () => 1;\n',
      'src/features/Widget.tsx': 'export function Widget() { return null; }\n',
      'src/hooks/useLibrary.ts': 'export const useLibrary = () => 1;\n',
      'src/components/ui/BadUi.tsx': [
        "import { apiGet } from '../../api/client';",
        "import { Widget } from '../../features/Widget';",
        "import { useLibrary } from '../../hooks/useLibrary';",
        'export function BadUi() { return [apiGet(), Widget, useLibrary()]; }',
      ].join('\n'),
      'src/features/View.tsx': [
        "import type { ApiItem } from '../api/client';",
        "import { apiGet } from '../api/client';",
        'export function View(_x: ApiItem) { fetch("/x"); return apiGet(); }',
      ].join('\n'),
      'src/hooks/useBad.ts': [
        "import { Widget } from '../features/Widget';",
        'export const useBad = () => Widget;',
      ].join('\n'),
      'src/utils/badUtil.ts': [
        "import { useState } from 'react';",
        'export const badUtil = () => useState;',
      ].join('\n'),
      'server/index.ts': [
        "import './routes/badRoute';",
        "import './store/badStore';",
        "import './utils/badUtil';",
      ].join('\n'),
      'server/services/svc.ts': 'export const svc = () => 1;\n',
      'server/routes/badRoute.ts': [
        "import fs from 'node:fs';",
        'export const badRoute = () => { fs.existsSync("."); return fetch("http://example.com"); };',
      ].join('\n'),
      'server/store/badStore.ts': [
        "import { badRoute } from '../routes/badRoute';",
        'export const badStore = () => badRoute;',
      ].join('\n'),
      'server/utils/badUtil.ts': [
        "import { svc } from '../services/svc';",
        'export const badServerUtil = () => svc;',
      ].join('\n'),
    });

    const { violations } = analyzeProject(dir);
    const has = (file, rule) => violations.some((v) => v.file === file && v.rule === rule);

    expect(has('src/components/ui/BadUi.tsx', 'soc/ui-no-domain-imports')).toBe(true);
    expect(violations.filter((v) => v.file === 'src/features/View.tsx' && v.rule === 'soc/view-no-direct-api')).toHaveLength(1);
    expect(has('src/features/View.tsx', 'soc/no-raw-fetch-outside-api')).toBe(true);
    expect(has('src/hooks/useBad.ts', 'soc/hooks-no-ui-imports')).toBe(true);
    expect(has('src/utils/badUtil.ts', 'soc/pure-layer-imports')).toBe(true);
    expect(violations.filter((v) => v.file === 'server/routes/badRoute.ts' && v.rule === 'soc/routes-stay-thin')).toHaveLength(2);
    expect(has('server/store/badStore.ts', 'soc/server-layer-boundaries')).toBe(true);
    expect(has('server/utils/badUtil.ts', 'soc/server-layer-boundaries')).toBe(true);
  });

  it('enforces modularity caps and tiny single-use module detection while exempting types/barrels/multi-use', () => {
    const longLines = Array.from({ length: 305 }, (_, i) => `export const v${i} = ${i};`).join('\n');
    const dir = createFixture({
      'src/main.tsx': [
        "import './long';",
        "import './BigView';",
        "import './tinyOne';",
        "import './sharedTiny';",
        "import './typesOnly';",
        "import './barrel';",
        "import './consumer';",
      ].join('\n'),
      'src/consumer.ts': "import { shared } from './sharedTiny';\nexport const c = () => shared;\n",
      'src/long.ts': longLines,
      'src/BigView.tsx': `
export function BigView() {
  const a = useState(0);
  const b = useState(0);
  const c = useState(0);
  const d = useState(0);
  const e = useState(0);
  const f = useState(0);
  const g = useState(0);
  const h = useState(0);
  const i = useEffect(() => {}, []);
  return [a, b, c, d, e, f, g, h, i];
}
`,
      'src/tinyOne.ts': 'export const onlyOne = 1;\n',
      'src/sharedTiny.ts': 'export const shared = 2;\n',
      'src/typesOnly.ts': 'export interface Item { id: string }\n',
      'src/barrel.ts': "export { shared } from './sharedTiny';\n",
    });

    const { violations } = analyzeProject(dir);
    const has = (file, rule) => violations.some((v) => v.file === file && v.rule === rule);

    expect(has('src/long.ts', 'mod/max-file-lines')).toBe(true);
    expect(has('src/BigView.tsx', 'mod/max-view-hooks')).toBe(true);
    expect(has('src/tinyOne.ts', 'mod/no-tiny-single-use-module')).toBe(true);
    expect(has('src/sharedTiny.ts', 'mod/no-tiny-single-use-module')).toBe(false);
    expect(has('src/typesOnly.ts', 'mod/no-tiny-single-use-module')).toBe(false);
    expect(has('src/barrel.ts', 'mod/no-tiny-single-use-module')).toBe(false);
  });

  it('detects 25+ line copy-paste clones and ignores short blocks', () => {
    const block = Array.from({ length: 26 }, (_, i) => `const value${i} = input + ${i} * 2;`).join('\n');
    const shortBlock = Array.from({ length: 10 }, (_, i) => `const short${i} = input + ${i};`).join('\n');
    const dir = createFixture({
      'src/main.tsx': "import './a';\nimport './b';\nimport './c';\nimport './d';\n",
      'src/a.ts': `export function alpha(input: number) {\n${block}\nreturn value0;\n}\n`,
      'src/b.ts': `export function beta(input: number) {\n${block}\nreturn value0;\n}\n`,
      'src/c.ts': `export function gamma(input: number) {\n${shortBlock}\nreturn short0;\n}\n`,
      'src/d.ts': `export function delta(input: number) {\n${shortBlock}\nreturn short0;\n}\n`,
    });

    const { violations } = analyzeProject(dir);
    const dupes = violations.filter((v) => v.rule === 'dup/no-copy-paste-blocks');
    expect(dupes).toHaveLength(1);
    expect(dupes[0].file).toBe('src/b.ts');
  });

  it('detects orphan files and unused exports while respecting dynamic imports, namespaces, and tests', () => {
    const dir = createFixture({
      'src/main.tsx': [
        "import * as ns from './nsUsed';",
        "import { used } from './mixed';",
        "export const boot = () => [ns, used, import('./lazy')];",
      ].join('\n'),
      'src/nsUsed.ts': 'export const helperOne = 1;\nexport const helperTwo = 2;\n',
      'src/lazy.ts': 'export const lazyThing = 3;\n',
      'src/mixed.ts': 'export const used = 1;\nexport const tested = 2;\nexport const dead = 3;\n',
      'src/orphan.ts': 'export const nobody = 4;\n',
      'src/__tests__/mixed.test.ts': "import { tested } from '../mixed';\nvoid tested;\n",
    });

    const { violations } = analyzeProject(dir);
    const orphans = violations.filter((v) => v.rule === 'dead/no-orphan-files').map((v) => v.file);
    const unused = violations.filter((v) => v.rule === 'dead/no-unused-exports').map((v) => `${v.file}:${v.message}`);

    expect(orphans).toEqual(['src/orphan.ts']);
    expect(unused.some((m) => m.includes('src/mixed.ts') && m.includes('"dead"'))).toBe(true);
    expect(unused.some((m) => m.includes('"used"') || m.includes('"tested"'))).toBe(false);
    expect(unused.some((m) => m.includes('src/nsUsed.ts'))).toBe(false);
    expect(unused.some((m) => m.includes('src/lazy.ts'))).toBe(false);
  });

  it('validates arch-exception comments, catches stale/boilerplate/wildcards, and bans silent eslint-disable', () => {
    const dir = createFixture({
      'src/main.tsx': [
        "import './good';",
        "import './badDirectives';",
        "import './stale';",
      ].join('\n'),
      'src/good.ts': [
        '// arch-exception(soc/no-raw-fetch-outside-api): Legacy stream beacon requires keepalive fetch before page unload.',
        'export const send = () => fetch("/beacon", { keepalive: true });',
      ].join('\n'),
      'src/badDirectives.ts': [
        '// eslint-disable',
        '// eslint-disable-next-line ds/no-hardcoded-surface-hex',
        '// arch-exception(ds/*): Wildcards must never be allowed in exceptions.',
        '// arch-exception(soc/unknown-rule): Unknown rule IDs must be rejected immediately.',
        '// arch-exception(soc/no-raw-fetch-outside-api): too short',
        '// arch-exception(soc/no-raw-fetch-outside-api): TODO remove this later once rewritten',
        'export const x = 1;',
      ].join('\n'),
      'src/stale.ts': [
        '// arch-exception(soc/no-raw-fetch-outside-api): Valid reason but no matching violation exists in this file.',
        'export const clean = 2;',
      ].join('\n'),
    });

    const { violations, metaErrors, activeExceptions } = analyzeProject(dir);
    expect(
      violations.some((v) => v.file === 'src/good.ts' && v.rule === 'soc/no-raw-fetch-outside-api')
    ).toBe(false);
    expect(activeExceptions).toHaveLength(1);
    expect(activeExceptions[0]).toMatchObject({
      file: 'src/good.ts',
      rule: 'soc/no-raw-fetch-outside-api',
    });

    const metaRules = metaErrors.map((e) => `${e.file}:${e.rule}`);
    expect(metaRules.filter((m) => m === 'src/badDirectives.ts:meta/no-silent-disable')).toHaveLength(2);
    expect(metaRules.filter((m) => m === 'src/badDirectives.ts:meta/invalid-exception')).toHaveLength(4);
    expect(metaRules).toContain('src/stale.ts:meta/invalid-exception');
  });

  it('ratchets baseline strictly downward and deletes it at zero debt', () => {
    const dir = createFixture({});
    const initial = [
      { file: 'src/a.ts', line: 1, rule: 'soc/no-raw-fetch-outside-api', message: 'm1' },
      { file: 'src/a.ts', line: 2, rule: 'soc/no-raw-fetch-outside-api', message: 'm2' },
    ];
    expect(initBaseline(dir, initial)).toEqual({ deleted: false, total: 2 });
    expect(() => initBaseline(dir, initial)).toThrow(/already exists/);

    expect(compareWithBaseline(dir, initial)).toMatchObject({ added: [], stale: [], totalActual: 2 });

    const increased = [...initial, { file: 'src/b.ts', line: 1, rule: 'soc/no-raw-fetch-outside-api', message: 'm3' }];
    expect(compareWithBaseline(dir, increased).added).toHaveLength(1);
    expect(() => ratchetBaseline(dir, increased)).toThrow(/Refusing to ratchet upward/);

    const reduced = [initial[0]];
    expect(compareWithBaseline(dir, reduced).stale).toHaveLength(1);
    expect(ratchetBaseline(dir, reduced)).toMatchObject({ deleted: false, total: 1, previous: 2 });

    expect(ratchetBaseline(dir, [])).toMatchObject({ deleted: true, total: 0, previous: 1 });
    expect(fs.existsSync(path.join(dir, BASELINE_FILENAME))).toBe(false);
    // Zero-debt mode rejects any new violation once baseline is deleted
    expect(compareWithBaseline(dir, reduced).added).toHaveLength(1);
  });
});
