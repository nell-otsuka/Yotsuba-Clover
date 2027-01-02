// Opens every view while the server answers slowly and lists what moves or changes size once the
// rest arrives. Run `npm run ui-check` or a build into ui-check-out/dist first.
// npm run ui-check:jumps                    phone and desktop, all views
// npm run ui-check:jumps -- tablet title    only this size and these views
import path from 'node:path';
import { device, sleep } from './device.mjs';
import { startServer } from './server.mjs';
import { DIALOGS, PAGES } from './views.mjs';

const [sizes = 'phone,desktop', only = ''] = process.argv.slice(2);
const OUT = path.resolve('ui-check-out');
const PER_SIZE = 5;
/** Titles opened from inside the app, which knows a part of them already. */
const INSIDE = {
  'open-title': ['/anime', '^Open Lanterns'],
  'open-missing': ['/anime', '^Open Hollow'],
  'open-similar': ['/title/jf-0', '^Open Not Here 1'],
  'open-discover': ['/discover?tab=anime', '^Open '],
};

/**
 * Runs in the page before the app does. Remembers where every heading, button, field and section
 * first stood and how large every window opened, and notes what is somewhere else later on.
 */
const WATCH = `(() => {
  window.__jumps = new Map();
  const seen = new Map();
  let scope = null;
  let page = '';
  // What moves right after a tap or a key was asked for
  let quietUntil = 0;
  for (const type of ['click', 'input']) addEventListener(type, () => (quietUntil = performance.now() + 500), true);
  const track = (key, kind, label, now) => {
    const last = seen.get(key);
    seen.set(key, { ...now, still: last && last.y === now.y && last.h === now.h ? last.still + 1 : 0, first: last?.first ?? now });
    // Only what stood still before can jump. The rest is an animation.
    if (!last || last.still < 3 || (now.is && now.is !== last.is)) return;
    const by = kind === 'RESIZES' ? now.h - last.h : now.y - last.y;
    if (Math.abs(by) < 3) return;
    const note = kind + ' ' + label;
    window.__jumps.set(note, (window.__jumps.get(note) || 0) + Math.round(by));
  };
  setInterval(() => {
    if (performance.now() < quietUntil) return seen.clear();
    const windows = [...document.querySelectorAll('[aria-modal=true],[role=dialog],[role=menu],[role=listbox]')].filter((e) => e.getClientRects().length && !e.parentElement.closest('[role=dialog]'));
    const top = windows.at(-1) || document;
    if (top !== scope || page !== location.pathname) seen.clear();
    page = location.pathname;
    scope = top;
    // A window that still opens is not in its place yet
    if (top !== document && document.getAnimations().some((a) => a.effect?.target?.contains(top))) return seen.clear();
    const base = top === document ? -scrollY : top.getBoundingClientRect().y;
    if (top !== document) track(top, 'RESIZES', top.getAttribute('aria-label') || top.textContent.trim().slice(0, 30), { y: 0, h: Math.round(top.getBoundingClientRect().height) });
    const count = new Map();
    for (const e of top.querySelectorAll('h1,h2,h3,button,input,section[aria-label]')) {
      const r = e.getBoundingClientRect();
      if (!r.width || e.closest('[inert],[aria-hidden=true],[role=status],header,aside,nav')) continue;
      let y = r.y - base;
      for (let p = e.parentElement; p && p !== top; p = p.parentElement) y += p.scrollTop && p !== document.documentElement && p !== document.body ? p.scrollTop : 0;
      const label = (e.getAttribute('aria-label') || e.placeholder || e.textContent).trim().replace(/\\s+/g, ' ').slice(0, 40);
      if (!label) continue;
      const nth = (count.get(e.tagName + label) || 0) + 1;
      count.set(e.tagName + label, nth);
      // The same button in every row says nothing about one of them
      if (nth > 1) continue;
      track(e.tagName + label, 'MOVES', e.tagName.toLowerCase() + ' "' + label + '"', { y: Math.round(y), h: 0, is: /BUTTON|INPUT/.test(e.tagName) ? e : null });
    }
  }, 40);
})()`;

const server = await startServer({ dist: `${OUT}/dist`, video: `${OUT}/video.mp4` });
const views = [
  ...Object.entries(PAGES).map(([name, url]) => [name, [url]]),
  ...Object.entries(DIALOGS),
  ...Object.entries(INSIDE),
].filter(([name]) => !only || only.split(',').some((part) => name.startsWith(part)));
const found = [];

async function check(size, queue) {
  const page = await device(size, server.url, OUT);
  await page.call('Page.addScriptToEvaluateOnNewDocument', { source: WATCH });
  await page.go('/', 300);
  while (queue.length) {
    const [name, [url, ...taps]] = queue.shift();
    if (name === 'navigation' && page.w >= 640) continue;
    if (name === 'player-room-hidden' && page.w >= 1024) continue;
    await page.js(`document.cookie='lag=1;path=/'`);
    await page.go(url, taps.length ? 700 : 2600);
    for (const tap of taps) {
      await (tap.startsWith('type:')
        ? page.type(tap.slice(5))
        : tap.startsWith('context:')
          ? page.context(tap.slice(8))
          : page.tap(tap, 40));
    }
    if (taps.length) await sleep(1500);
    const jumps = JSON.parse((await page.js('JSON.stringify([...window.__jumps||[]])')) || '[]');
    // What moved together is one jump, named after the first two things in it
    const groups = Map.groupBy(
      jumps.filter(([, by]) => Math.abs(by) > 2),
      ([, by]) => by
    );
    for (const [by, notes] of groups)
      found.push(
        `${size} ${name}: ${by}px ${notes
          .slice(0, 2)
          .map(([note]) => note)
          .join(', ')}${notes.length > 2 ? ` and ${notes.length - 2} more` : ''}`
      );
  }
  found.push(...page.errors.map((error) => `${size}: ${error}`));
  await page.close();
}

await Promise.all(
  sizes.split(',').flatMap((size) => {
    const queue = [...views];
    return Array.from({ length: PER_SIZE }, () => check(size, queue));
  })
);
server.close();
console.log(found.sort().join('\n') || 'Nothing moves');
process.exit();
