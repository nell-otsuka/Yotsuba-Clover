// A hidden Chrome that behaves like one kind of device, driven over its debugging connection.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

/** Set CHROME_PATH when Chrome is somewhere else. */
const CHROME = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && fs.existsSync(p));

export const SIZES = {
  phone: [390, 844, true],
  small: [360, 640, true],
  land: [844, 390, true],
  tablet: [820, 1180, true],
  desktop: [1440, 900, false],
  wide: [1920, 1080, false],
};
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function device(kind, base, out) {
  if (!CHROME) throw new Error('Chrome not found. Set CHROME_PATH.');
  const [w, h, mobile] = SIZES[kind];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-check-'));
  const pr = spawn(
    CHROME,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${dir}`,
      '--mute-audio',
      '--autoplay-policy=no-user-gesture-required',
      '--hide-scrollbars',
      '--no-first-run',
      '--disable-component-update',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
  let port;
  for (let i = 0; i < 60 && !port; i++) {
    await sleep(200);
    try {
      port = fs.readFileSync(dir + '/DevToolsActivePort', 'utf8').split('\n')[0];
    } catch {
      // Wait for Chrome to write DevToolsActivePort
    }
  }
  let t;
  for (let i = 0; i < 40 && !t; i++) {
    try {
      t = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(
        (x) => x.type === 'page'
      );
    } catch {
      // Wait for DevTools target list to become ready
    }
    if (!t) await sleep(200);
  }
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));
  let id = 0;
  const wait = new Map(),
    errors = [];
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    wait.get(m.id)?.(m);
    wait.delete(m.id);
    if (m.method === 'Runtime.exceptionThrown')
      errors.push(m.params.exceptionDetails.exception?.description?.slice(0, 250));
  });
  const call = (method, params = {}) =>
    new Promise((r) => {
      wait.set(++id, r);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const js = async (e) => {
    const m = await call('Runtime.evaluate', {
      expression: e,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    return m.result?.exceptionDetails
      ? 'ERR ' + m.result.exceptionDetails.exception?.description?.slice(0, 200)
      : m.result?.result?.value;
  };
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Emulation.setFocusEmulationEnabled', { enabled: true });
  await call('Emulation.setDeviceMetricsOverride', {
    width: w,
    height: h,
    deviceScaleFactor: mobile ? 2 : 1,
    mobile,
  });
  if (mobile) {
    await call('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await call('Emulation.setEmulatedMedia', {
      features: [
        { name: 'hover', value: 'none' },
        { name: 'pointer', value: 'coarse' },
      ],
    });
  }
  const findElement = (l, tries = 15) =>
    (async () => {
      const find = () =>
        js(
          `(()=>{const find=root=>[...root?.querySelectorAll('button,a,input,[role=button]')??[]].filter(b=>b.getClientRects().length).find(b=>new RegExp(${JSON.stringify(l)}).test(b.getAttribute('aria-label')||b.textContent.trim()));const e=find([...document.querySelectorAll('[aria-modal=true],[role=listbox]')].at(-1))??find(document);if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return[r.x+r.width/2,r.y+r.height/2]})()`
        );
      let b = await find();
      // The page may still be loading
      for (let i = 0; !b && i < tries; i++) {
        await sleep(100);
        b = await find();
      }
      if (!b) return (errors.push('Not found: ' + l), null);
      return b;
    })();
  return {
    kind,
    w,
    h,
    isTouch: mobile,
    call,
    js,
    errors,
    go: async (u, ms = 900) => {
      await call('Page.navigate', { url: base + u });
      await sleep(ms);
    },
    shot: async (n, full) => {
      const m = await call('Page.captureScreenshot', {
        format: 'png',
        ...(full
          ? {
              captureBeyondViewport: true,
              clip: {
                x: 0,
                y: 0,
                width: w,
                height: Math.min(full, await js('document.documentElement.scrollHeight')),
                scale: 1,
              },
            }
          : {}),
      });
      fs.writeFileSync(`${out}/${kind}-${n}.png`, Buffer.from(m.result.data, 'base64'));
    },
    /** Looks in the open dialog first, since the page behind it cannot be used. */
    tap: async (l, tries = 15) => {
      const b = await findElement(l, tries);
      if (!b) return null;
      if (mobile) {
        await call('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: b[0], y: b[1] }],
        });
        await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else
        for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
          await call('Input.dispatchMouseEvent', {
            type,
            x: b[0],
            y: b[1],
            button: type === 'mouseMoved' ? 'none' : 'left',
            clickCount: 1,
          });
      await sleep(500);
      return b;
    },
    /** Right-clicks on mouse devices and long-presses on touch devices. */
    context: async (l, tries = 15) => {
      const b = await findElement(l, tries);
      if (!b) return null;
      if (mobile) {
        await call('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: b[0], y: b[1] }],
        });
        await sleep(550);
        await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else
        for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
          await call('Input.dispatchMouseEvent', {
            type,
            x: b[0],
            y: b[1],
            button: type === 'mouseMoved' ? 'none' : 'right',
            clickCount: 1,
          });
      await sleep(350);
      return b;
    },
    type: async (text) => {
      await call('Input.insertText', { text });
      await sleep(700);
    },
    /** Rests the mouse on the first visible element that matches. */
    hover: async (selector) => {
      const b = await js(
        `(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>b.getClientRects().length&&!b.closest('[inert]'));if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return[r.x+r.width/2,r.y+Math.min(r.height/2,60)]})()`
      );
      if (!b) return errors.push('Nothing to hover: ' + selector);
      await sleep(150);
      await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: b[0], y: b[1] });
      await sleep(700);
    },
    touch: (type, x, y) =>
      call('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
      }),
    sheet: async (file, name, width) => {
      await call('Emulation.setDeviceMetricsOverride', {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await call('Page.navigate', { url: 'file:///' + file.replaceAll('\\', '/') });
      // A busy computer needs longer to load all pictures
      for (let i = 0; i < 100; i++) {
        await sleep(200);
        if (await js(`document.readyState==='complete'&&document.images.length>0`)) break;
      }
      const height = await js('document.documentElement.scrollHeight');
      const m = await call('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width, height, scale: 1 },
      });
      fs.writeFileSync(`${out}/${name}.png`, Buffer.from(m.result.data, 'base64'));
    },
    close: async () => {
      ws.close();
      pr.kill();
      await sleep(500);
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    },
  };
}
