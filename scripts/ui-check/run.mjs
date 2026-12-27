// Opens every view on every screen size, saves a picture of each and lists what is unbalanced.
// npm run ui-check                      all sizes, all views
// npm run ui-check -- phone,land        only these sizes
// npm run ui-check -- phone title,player  only these views
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { AUDIT } from './audit.mjs';
import { device, SIZES, sleep } from './device.mjs';
import { startServer } from './server.mjs';

const [sizes = Object.keys(SIZES).join(','), only = ''] = process.argv.slice(2);
const OUT = path.resolve('ui-check-out');
const VIDEO = path.join(OUT, 'video.mp4');
const DIST = path.join(OUT, 'dist');
fs.mkdirSync(OUT, { recursive: true });
for (const file of fs.readdirSync(OUT)) if (file.endsWith('.png')) fs.rmSync(path.join(OUT, file));
// Its own build, so a server that runs from dist/ keeps the released app
execFileSync(process.execPath, [
  'node_modules/vite/bin/vite.js',
  'build',
  '--outDir',
  DIST,
  '--emptyOutDir',
  '--logLevel',
  'error',
]);
if (!fs.existsSync(VIDEO)) {
  // Always silent. Set FFMPEG_PATH when ffmpeg is not on the PATH.
  execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', [
    ...'-v error -y -f lavfi -i gradients=s=1280x720:c0=0x3b6ea5:c1=0xf2d7b6:c2=0xe07a5f:n=3:speed=0.02:d=90:r=24'.split(
      ' '
    ),
    ...'-f lavfi -i anullsrc=r=48000:cl=stereo -t 90 -c:v libx264 -preset veryfast -crf 30 -pix_fmt yuv420p -c:a aac -movflags +faststart'.split(
      ' '
    ),
    VIDEO,
  ]);
}

const PAGES = {
  anime: '/anime',
  movies: '/movies',
  tv: '/tv',
  title: '/title/jf-0',
  season: '/title/jf-0?s=2',
  movie: '/title/jf-15',
  missing: '/title/jf-6',
  upcoming: '/title/jf-13',
  schedule: '/schedule',
  discover: '/discover',
  'discover-anime': '/discover?tab=anime',
  downloads: '/downloads',
  system: '/system',
  storage: '/system/storage',
  profile: '/settings/profile',
  playback: '/settings/playback',
  syncplay: '/settings/syncplay',
  anilist: '/settings/anilist',
  users: '/settings/users',
  services: '/settings/services',
  library: '/settings/library',
  'download-settings': '/settings/downloads',
};
/** Cards under the mouse, on sizes that have one: the page and what to rest on. */
const HOVERS = {
  'hover-resume': ['/anime', '.group:has(.card-actions .bg-accent)'],
  'hover-poster': ['/anime', '.grid .group:has(.card-actions)'],
  'hover-episode': ['/title/jf-0', '[aria-label="Episodes"] .group'],
  'hover-added': ['/downloads', '[aria-label="Recently added"] .group'],
};
/** Opened with taps, by the name of each button. */
const DIALOGS = {
  releases: ['/title/jf-6', '^Pick Release|^Releases'],
  'releases-all': ['/title/jf-6', '^Pick Release|^Releases', '^Season$', '^All Seasons$'],
  'releases-movie': ['/title/jf-15', '^Pick Release'],
  'title-menu': ['/title/jf-0', '^More actions$'],
  'title-menu-saved': ['/title/jf-13', '^More actions$'],
  rewatch: ['/title/jf-2', '^Rewatch$'],
  'rewatch-stop': ['/title/jf-5', '^More actions$', '^Stop Rewatch$'],
  trailer: ['/title/jf-0', '^Official Trailer$'],
  library: ['/settings/library', '^New Library$'],
  artwork: ['/title/jf-0', '^More actions$', 'Change Artwork'],
  'artwork-search': [
    '/title/jf-0',
    '^More actions$',
    'Change Artwork',
    '^Search artwork$',
    'type:found',
  ],
  'title-anilist': ['/title/jf-0?s=2', '^AniList:'],
  subtitles: ['/title/jf-0', '^More actions$', 'Manage Subtitles'],
  delete: ['/title/jf-0', '^More actions$', 'Delete Files'],
  language: ['/settings/downloads', '^Subtitle Language$'],
  genres: ['/anime', '^Filter by genre$'],
  seasons: ['/anime', '^Filter by season$'],
  'seasons-discover': ['/discover?tab=anime&season=2026-spring', '^Filter by season$'],
  'no-matches': ['/anime?season=1999-fall', '^Filter by season$'],
  sort: ['/anime', '^Sort'],
  search: ['/anime', '^Search'],
  'search-discover': ['/anime', '^Search', 'type:the'],
  account: ['/anime', '^Account menu$'],
  parties: ['/anime', 'Syncplay|Watch part'],
  navigation: ['/anime', '^Open navigation'],
  player: ['/watch/jf-0?s=1&e=5'],
  'player-screenshot': ['/watch/jf-0?s=1&e=5', '^Screenshot$'],
  'player-movie': ['/watch/jf-15'],
  'player-subtitles': ['/watch/jf-0?s=1&e=5', '^Subtitles:'],
  'player-subtitle-settings': ['/watch/jf-0?s=1&e=5', '^Subtitles:', '^Subtitle Settings$'],
  'player-audio': ['/watch/jf-0?s=1&e=5', '^Audio Track'],
  'player-settings': ['/watch/jf-0?s=1&e=5', '^Playback Settings$'],
  'anilist-off': ['/settings/anilist', '^Use My AniList History$'],
  'player-room': ['/watch/jf-0?s=1&e=5', '^Syncplay', '^Join$'],
  'player-room-hidden': ['/watch/jf-0?s=1&e=5', '^Syncplay', '^Join$', '^Hide Chat$'],
  'player-anilist': ['/watch/jf-0?s=1&e=5', '^AniList$'],
  'player-anilist-search': ['/watch/jf-0?s=1&e=5', '^AniList$', '^Change$'],
};

const server = await startServer({ dist: DIST, video: VIDEO });
const wanted = (name) => !only || only.split(',').some((part) => name.startsWith(part));
const report = [];
const seen = new Set();
/** Each problem once per size, under the first view that shows it. */
const note = (size, name, line) => {
  if (seen.has(size + line)) return;
  seen.add(size + line);
  report.push(`${size} ${name}: ${line}`);
};

async function check(size, part) {
  const page = await device(size, server.url, OUT);
  const names = [];
  const look = async (name) => {
    await page.shot(name);
    names.push(name);
    for (const line of await page.js(AUDIT)) note(size, name, line);
  };
  for (const [name, url] of Object.entries(PAGES)) {
    if (part !== 'pages' || !wanted(name)) continue;
    await page.go(url);
    await look(name);
    // The rest of a long page, one screen at a time
    for (let screen = 2; screen <= 4; screen++) {
      const moved = await page.js(
        `(()=>{const y=scrollY;scrollTo(0,y+innerHeight-100);return scrollY-y})()`
      );
      if (moved < 60) break;
      await sleep(250);
      await look(`${name}-${screen}`);
    }
  }
  for (const [name, [url, selector]] of Object.entries(HOVERS)) {
    if (part !== 'dialogs' || !wanted(name) || page.isTouch) continue;
    await page.go(url);
    await page.hover(selector);
    await look(name);
  }
  for (const [name, [url, ...taps]] of Object.entries(DIALOGS)) {
    if (part !== 'dialogs' || !wanted(name) || (name === 'navigation' && page.w >= 640)) continue;
    if (name === 'player-room-hidden' && page.w >= 1024) continue;
    await page.go(url, name.startsWith('player') ? 1800 : 900);
    if (name.startsWith('player')) {
      await page.js(`document.querySelector('video')?.pause()`);
      await sleep(300);
    }
    for (const tap of taps)
      await (tap.startsWith('type:') ? page.type(tap.slice(5)) : page.tap(tap));
    await sleep(400);
    await look(name);
    // The page would go back into the room by itself
    if (name.startsWith('player-room')) await page.tap('^Leave room$');
  }
  if (part === 'dialogs' && wanted('setup')) {
    await page.go('/?setup=1');
    await look('setup');
    await page.js(`scrollTo(0, 9999)`);
    await look('setup-end');
  }
  if (part === 'dialogs' && wanted('login')) {
    await page.js(`document.cookie='guest=1;path=/'`);
    await page.go('/');
    await look('login');
  }
  for (const error of new Set(page.errors)) report.push(`${size}: ${error}`);
  // All pictures of this size on one sheet
  const width = Math.min(page.w, 480);
  const columns = Math.floor(2400 / (width + 12));
  const cells = names.map(
    (name) => `<figure><img src="${size}-${name}.png"><figcaption>${name}</figcaption></figure>`
  );
  for (let i = 0, sheet = 1; i < cells.length; i += columns * 2, sheet++) {
    const file = path.join(OUT, `sheet-${size}-${part}-${sheet}.html`);
    fs.writeFileSync(
      file,
      `<style>body{margin:0;background:#444;display:grid;align-content:start;grid-template-columns:repeat(${columns},${width}px);gap:12px;font:16px sans-serif;color:#fff}figure{margin:0}img{width:100%;display:block}</style>${cells.slice(i, i + columns * 2).join('')}`
    );
    await page.sheet(file, `sheet-${size}-${part}-${sheet}`, 2400);
    fs.rmSync(file);
  }
  await page.close();
}

const queue = sizes.split(',').flatMap((size) => [
  [size, 'pages'],
  [size, 'dialogs'],
]);
// Six at a time keeps the computer usable
await Promise.all(
  [0, 1, 2, 3, 4, 5].map(async () => {
    while (queue.length) await check(...queue.shift());
  })
);
server.close();
fs.writeFileSync(path.join(OUT, 'report.txt'), report.join('\n'));
console.log(report.join('\n') || 'Nothing unbalanced found');
console.log(`\nPictures: ${OUT}`);
process.exit();
