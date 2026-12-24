import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import fss from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { createServer } = require('../server.js');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ].filter(Boolean);
  return candidates.find(p => fss.existsSync(p));
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

const browserPath = findBrowser();
if (!browserPath) {
  console.error('SKIP: no Chrome or Edge found (set CHROME_PATH to run the smoke test).');
  process.exit(0);
}

let tmp, profile, server, browser, ws, cdp;
let passed = 0;

function check(cond, label, detail) {
  if (!cond) {
    throw new Error('FAILED: ' + label + (detail !== undefined ? ' — ' + JSON.stringify(detail) : ''));
  }
  passed++;
  console.log('  ok  ' + label);
}

async function main() {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'simlab-smoke-'));
  profile = await fs.mkdtemp(path.join(os.tmpdir(), 'simlab-chrome-'));
  for (const f of ['index.html', 'style.css', 'engine.js', 'editor.js']) {
    await fs.copyFile(path.join(ROOT, f), path.join(tmp, f));
  }
  for (const d of ['sims', 'templates', 'vendor', 'lib']) {
    await fs.cp(path.join(ROOT, d), path.join(tmp, d), { recursive: true });
  }

  server = createServer({ rootDir: tmp });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const debugPort = await freePort();

  browser = spawn(browserPath, [
    '--headless=new',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu',
    '--disable-extensions', '--window-size=1280,900', 'about:blank'
  ], { stdio: 'ignore' });

  let wsUrl = null;
  for (let i = 0; i < 150 && !wsUrl; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
      const page = list.find(t => t.type === 'page');
      if (page) wsUrl = page.webSocketDebuggerUrl;
    } catch {   }
    if (!wsUrl) await sleep(100);
  }
  if (!wsUrl) throw new Error('Chrome DevTools endpoint did not come up');

  ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', () => reject(new Error('DevTools socket failed')), { once: true });
  });
  cdp = new CDP(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');

  async function evaluate(expression) {
    const res = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) {
      const d = res.exceptionDetails;
      throw new Error('Page threw: ' + ((d.exception && d.exception.description) || d.text));
    }
    return res.result.value;
  }

  async function waitFor(expression, label, timeout = 8000) {
    const start = Date.now();
    let last;
    while (Date.now() - start < timeout) {
      try {
        last = await evaluate(expression);
        if (last) return last;
      } catch (e) { last = e.message; }
      await sleep(75);
    }
    throw new Error(`Timed out waiting for ${label} (last: ${JSON.stringify(last)})`);
  }

  async function snap() {
    return evaluate(`(() => {
      const $ = id => document.getElementById(id);
      const shown = el => !!el && !el.hidden && getComputedStyle(el).display !== 'none';
      const cm = document.querySelector('.CodeMirror');
      return {
        heading: $('sim-name').textContent,
        error: shown($('error')) ? $('error').textContent : '',
        status: $('status').textContent,
        note: shown($('note')) ? $('note').textContent : '',
        count: $('count').textContent,
        canvases: [...document.querySelectorAll('#stage canvas')].map(c => c.className),
        stageShown: shown($('stage')),
        stats: shown($('readout')) ? $('readout').querySelectorAll('.stat').length : 0,
        mathLines: shown($('math')) ? [...$('math').querySelectorAll('.math-line')].map(e => e.textContent) : [],
        params: shown($('params')) ? $('params').querySelectorAll('input[type=range]').length : 0,
        nextDisabled: $('next').disabled,
        playDisabled: $('play').disabled,
        sliderDisabled: [...document.querySelectorAll('#params input[type=range]')].map(i => i.disabled),
        playText: $('play').textContent,
        hasCM: !!cm,
        code: cm ? cm.CodeMirror.getValue() : $('code').value
      };
    })()`);
  }

  const setCode = text => evaluate(
    `(() => { document.querySelector('.CodeMirror').CodeMirror.setValue(${JSON.stringify(text)}); return true; })()`
  );
  const openSim = name => evaluate(
    `(() => { const p = document.getElementById('pick'); p.value = ${JSON.stringify(name)}; p.dispatchEvent(new Event('change')); return true; })()`
  );
  const click = id => evaluate(`document.getElementById(${JSON.stringify(id)}).click()`);

  const MATH_SIM = `Engine.register({
  name: 'Math only',
  init() { return { state: { x: 1 }, note: 'start' }; },
  step(s) { return { state: { x: s.x + 1 }, note: 'x = ' + (s.x + 1) }; },
  math(s) { return ['x_{n+1} = x_n + 1', 'x = ' + s.x]; }
});
`;

  console.log('Loading the lab');
  await cdp.send('Page.navigate', { url: base + '/' });
  await waitFor(`document.getElementById('sim-name').textContent === 'sims/gradient.js' && !!document.querySelector('.CodeMirror') && document.getElementById('status').textContent === 'Saved'`, 'first sim to load');
  let s = await snap();
  check(s.heading === 'sims/gradient.js', 'first sim (alphabetical) opens', s.heading);
  check(s.hasCM, 'CodeMirror editor is active');
  check(s.status === 'Saved', 'status starts as Saved', s.status);
  check(s.error === '', 'no error banner on a good sim', s.error);
  check(s.stageShown && s.canvases.length === 1 && s.canvases[0] === 'main', 'gradient shows one main canvas', s.canvases);
  check(s.stats === 0, 'gradient shows no readout block', s.stats);
  check(s.mathLines.length === 0, 'gradient shows no math block', s.mathLines);
  check(s.params === 1, 'gradient shows its one slider', s.params);
  check(s.count === 'Step 0' && s.note.length > 0, 'step counter and note are present', { count: s.count, note: s.note });
  check(s.code.includes('Gradient descent'), 'editor contains the gradient source');

  const note0 = s.note;
  await click('next'); await click('next');
  s = await snap();
  check(s.count === 'Step 2', 'Step twice reaches Step 2', s.count);
  check(s.note !== note0, 'note updates per step');
  await click('back');
  s = await snap();
  check(s.count === 'Step 1', 'Back returns to Step 1', s.count);

  console.log('Switching sims');
  await openSim('kmeans');
  await waitFor(`document.getElementById('sim-name').textContent === 'sims/kmeans.js' && document.querySelectorAll('#stage canvas').length === 1`, 'kmeans to load');
  s = await snap();
  check(s.status === 'Saved' && s.code.includes('K-means'), 'kmeans source loads in the editor', s.status);
  check(s.canvases.length === 1 && s.stats === 0 && s.mathLines.length === 0, 'kmeans shows only a canvas', s);
  for (let i = 0; i < 3; i++) await click('next');
  s = await snap();
  check(s.count === 'Step 3', 'kmeans steps', s.count);

  console.log('New sim from the starter template');
  await evaluate(`(() => { window.prompt = () => 'smoke-test'; window.alert = m => { window.__alert = String(m); }; return true; })()`);
  await click('new-sim');
  await waitFor(`document.getElementById('sim-name').textContent === 'sims/smoke-test.js' && document.getElementById('status').textContent === 'Saved' && document.querySelectorAll('#readout .stat').length === 3`, 'new sim to open');
  s = await snap();
  check(s.canvases.length === 1 && s.canvases[0] === 'main', 'starter shows a main canvas', s.canvases);
  check(s.stats === 3, 'starter shows three readout cards', s.stats);
  check(s.params === 1 && s.mathLines.length === 0, 'starter shows one slider and no math block', { params: s.params, math: s.mathLines });
  check(s.note.includes('drifts'), 'starter note is shown', s.note);
  const created = await fs.readFile(path.join(tmp, 'sims', 'smoke-test.js'), 'utf8');
  check(created.includes('Bouncing point'), 'New sim wrote sims/smoke-test.js from the template');
  const names = await evaluate(`[...document.getElementById('pick').options].map(o => o.value)`);
  check(names.includes('smoke-test'), 'new sim appears in the picker', names);

  await click('next');
  s = await snap();
  check(s.count === 'Step 1' && s.note.includes('The point is at'), 'starter steps and updates its readout state', s.note);

  console.log('Live edit to a math-only sim (adaptive layout)');
  await setCode(MATH_SIM);
  await waitFor(`(() => { const m = document.getElementById('math'); return !m.hidden && m.querySelectorAll('.math-line').length === 2 && document.getElementById('stage').hidden; })()`, 'math-only preview');
  s = await snap();
  check(s.status === 'Unsaved changes', 'editing marks the sim unsaved', s.status);
  check(s.stageShown === false && s.canvases.length === 0, 'no canvas area without draw blocks', s.canvases);
  check(s.stats === 0 && s.params === 0, 'no readout or params blocks', { stats: s.stats, params: s.params });
  check(JSON.stringify(s.mathLines) === JSON.stringify(['x_{n+1} = x_n + 1', 'x = 1']), 'math lines render as text', s.mathLines);
  check(s.count === 'Step 0' && s.note === 'start', 'run resets on a successful edit', { count: s.count, note: s.note });
  await click('next');
  s = await snap();
  check(s.count === 'Step 1' && s.mathLines[1] === 'x = 2' && s.note === 'x = 2', 'math block follows the state', s.mathLines);

  console.log('Broken code freezes the last good frame');
  await setCode(`Engine.register({ name: 'Broken', init( {`);
  await waitFor(`!document.getElementById('error').hidden`, 'error banner');
  s = await snap();
  check(s.error.startsWith('Code error:'), 'syntax error is shown in the banner', s.error);
  check(s.heading === 'sims/smoke-test.js', 'preview stays on the selected sim', s.heading);
  check(s.mathLines[1] === 'x = 2' && s.count === 'Step 1', 'last good frame stays visible', { math: s.mathLines, count: s.count });
  check(s.nextDisabled === true, 'controls are frozen while the code is broken');

  const FIXED = MATH_SIM.replace('x: 1', 'x: 10').replace("['x_{n+1} = x_n + 1', 'x = ' + s.x]", "['y = ' + s.x]");
  await setCode(FIXED);
  await waitFor(`document.getElementById('error').hidden && !document.getElementById('math').hidden && document.querySelector('.math-line')?.textContent === 'y = 10'`, 'fixed preview');
  s = await snap();
  check(s.count === 'Step 0' && s.nextDisabled === false, 'fixing the code clears the banner and resets the run', { count: s.count, error: s.error });
  check(s.mathLines[0] === 'y = 10', 'new code is live', s.mathLines);

  console.log('Saving writes the real file');
  await click('save');
  await waitFor(`document.getElementById('status').textContent === 'Saved'`, 'saved status');
  s = await snap();
  const onDisk = await fs.readFile(path.join(tmp, 'sims', 'smoke-test.js'), 'utf8');
  check(onDisk === s.code, 'sims/smoke-test.js on disk matches the editor');
  check(onDisk.includes('x: 10'), 'saved content is the new code');
  const draftAfterSave = await evaluate(`localStorage.getItem('simlab:draft:smoke-test')`);
  check(draftAfterSave === null, 'draft is cleared after saving');

  console.log('Drafts survive a reload');
  const DRAFTED = FIXED + '// edited but not saved\n';
  await setCode(DRAFTED);
  await waitFor(`document.getElementById('status').textContent === 'Unsaved changes'`, 'unsaved status');
  check((await evaluate(`localStorage.getItem('simlab:draft:smoke-test')`)) === DRAFTED, 'draft is stored in localStorage');
  await cdp.send('Page.reload');
  await sleep(200);
  await waitFor(`document.getElementById('sim-name').textContent === 'sims/gradient.js' && !!document.querySelector('.CodeMirror') && document.getElementById('status').textContent === 'Saved'`, 'page reload');
  await openSim('smoke-test');
  await waitFor(`document.getElementById('status').textContent === 'Restored unsaved draft' && document.getElementById('sim-name').textContent === 'sims/smoke-test.js'`, 'draft restore');
  s = await snap();
  check(s.code === DRAFTED, 'draft text is restored into the editor');
  check(s.mathLines[0] === 'y = 10', 'restored draft is previewed');
  await click('save');
  await waitFor(`document.getElementById('status').textContent === 'Saved'`, 'saved draft');
  check((await fs.readFile(path.join(tmp, 'sims', 'smoke-test.js'), 'utf8')) === DRAFTED, 'saving the draft updates disk');
  check((await evaluate(`localStorage.getItem('simlab:draft:smoke-test')`)) === null, 'draft removed after saving the restored text');

  console.log('Opening a broken file shows only the banner');
  await fs.writeFile(path.join(tmp, 'sims', 'broken.js'), 'Engine.register({ name: "Broken", init( {\n');
  await cdp.send('Page.reload');
  await sleep(200);
  await waitFor(`document.getElementById('sim-name').textContent === 'sims/broken.js' && !!document.querySelector('.CodeMirror')`, 'reload after adding a broken file');
  s = await snap();
  check(s.error.startsWith('Code error:') && s.canvases.length === 0, 'a broken first sim opens as just the banner', s);
  await openSim('gradient');
  await waitFor(`document.getElementById('sim-name').textContent === 'sims/gradient.js' && document.getElementById('error').hidden && document.querySelectorAll('#stage canvas').length === 1`, 'good sim after broken');
  await openSim('broken');
  await waitFor(`document.getElementById('sim-name').textContent === 'sims/broken.js' && !document.getElementById('error').hidden && document.getElementById('error').textContent.startsWith('Code error:')`, 'broken sim open');
  s = await snap();
  check(s.error.startsWith('Code error:'), 'broken file shows its error', s.error);
  check(s.canvases.length === 0 && s.stageShown === false, 'no stale canvas from the previous sim', s.canvases);
  check(s.stats === 0 && s.mathLines.length === 0 && s.note === '' && s.count === '', 'no stale blocks from the previous sim');
  check(s.nextDisabled === true, 'controls are disabled without a run');
  const codeAfterBroken = await evaluate(`document.querySelector('.CodeMirror').CodeMirror.getValue()`);
  check(codeAfterBroken.includes('Broken'), 'the broken source is still editable in the editor');

  console.log('Optional-block edges: side-only canvas, empty math, throwing readout');
  const EDGE_SIM = `Engine.register({
  name: 'Edges',
  init() { return { state: { n: 0 }, note: 'ready' }; },
  step(s) { return { state: { n: s.n + 1 }, note: '' }; },
  drawSide(s, ctx, v) { ctx.fillStyle = v.color('b'); ctx.fillRect(v.x(0.4), v.y(0.6), 30, 20); },
  readout() { throw new Error('nope'); },
  math() { return ''; }
});
`;
  await setCode(EDGE_SIM);
  await waitFor(`document.getElementById('sim-name').textContent === 'sims/broken.js' && document.querySelectorAll('#stage canvas').length === 1 && !document.getElementById('error').hidden && document.getElementById('error').textContent.includes('readout error')`, 'edge sim preview');
  s = await snap();
  check(s.canvases.length === 1 && s.canvases[0] === 'side' && s.stageShown, 'a side-only canvas fills the stage', s.canvases);
  check(s.error.includes('readout error: nope'), 'throwing readout raises the banner', s.error);
  check(s.stats === 0 && s.mathLines.length === 0, 'empty math and failed readout stay hidden', { stats: s.stats, math: s.mathLines });
  check(s.nextDisabled === false, 'a render error alone does not freeze Step');
  await click('next');
  s = await snap();
  check(s.count === 'Step 1' && s.note === '', 'stepping still works and an empty note is hidden', { count: s.count, note: s.note });

  await openSim('gradient');
  await waitFor(`document.getElementById('sim-name').textContent === 'sims/gradient.js' && document.getElementById('error').hidden && document.getElementById('status').textContent === 'Saved' && document.querySelectorAll('#stage canvas').length === 1`, 'return to gradient');
  s = await snap();
  check(s.canvases[0] === 'main' && s.count === 'Step 0' && s.code.includes('Gradient descent'), 'switching back to a good sim recovers', s);

  console.log('Animated sim: version-control tells its story and animates');
  await openSim('version-control');
  await waitFor(`document.getElementById('sim-name').textContent === 'sims/version-control.js' && document.querySelectorAll('#stage canvas').length === 1 && document.getElementById('error').hidden && document.getElementById('count').textContent === 'Step 0'`, 'version-control to load');
  s = await snap();
  check(s.canvases.length === 1 && s.canvases[0] === 'main' && s.stats >= 3, 'version-control shows one canvas and its readout cards', { canvases: s.canvases, stats: s.stats });
  check(s.code.includes("edit('app.js'") && !s.code.includes('getContext'), 'version-control source reads like a story, not canvas code');
  await click('next');
  const shotA = await evaluate(`document.querySelector('#stage canvas').toDataURL()`);
  await sleep(160);
  const shotB = await evaluate(`document.querySelector('#stage canvas').toDataURL()`);
  check(shotA !== shotB, 'animated canvas keeps repainting (frames differ over time)');
  let conflictStep = null, mergeStep = null;
  for (let i = 2; i <= 20; i++) {
    await click('next');
    s = await snap();
    if (s.error) throw new Error(`version-control step ${i}: ${s.error}`);
    if (s.count !== 'Step ' + i) throw new Error(`version-control expected Step ${i}, got ${s.count}`);
    if (s.mathLines.some(l => l.includes('CONFLICT'))) conflictStep = i;
    if (s.mathLines.some(l => l.includes('merge commit'))) mergeStep = i;
  }
  check(conflictStep === 16, 'step 16 pauses on the merge conflict', conflictStep);
  check(mergeStep === 18, 'step 18 creates the merge commit with two parents', mergeStep);
  check(s.mathLines.some(l => l.includes('fast-forward')) && s.note.includes('Fast-forward'), 'last step is a fast-forward', { math: s.mathLines, note: s.note });
  check(s.playDisabled, 'Play locks once the story finishes');
  await click('next');
  s = await snap();
  check(s.count === 'Step 20' && s.error === '', 'Step on a finished story stays on the last frame', { count: s.count, error: s.error });

  console.log('A code error also freezes the sliders; Play is disabled on a finished run');
  await openSim('gradient');
  await waitFor(`document.getElementById('sim-name').textContent === 'sims/gradient.js' && document.getElementById('error').hidden && document.getElementById('status').textContent === 'Saved' && document.querySelectorAll('#stage canvas').length === 1`, 'back to gradient');
  await setCode(`Engine.register({ name: 'Broken', init( {`);
  await waitFor(`!document.getElementById('error').hidden`, 'error banner on gradient');
  s = await snap();
  check(s.params === 1 && JSON.stringify(s.sliderDisabled) === '[true]', 'slider is disabled while the code is broken', s.sliderDisabled);
  check(s.nextDisabled && s.playDisabled, 'Step and Play are disabled while the code is broken');

  const DONE_SIM = `Engine.register({
  name: 'Already done',
  params: [{ key: 'p', label: 'P', min: 0, max: 1, step: 0.1, value: 0.5 }],
  init() { return { state: {}, note: 'finished', done: true }; },
  step(s) { return { state: s, note: '' }; }
});
`;
  await setCode(DONE_SIM);
  await waitFor(`document.getElementById('error').hidden && document.getElementById('note').textContent === 'finished'`, 'done sim loads');
  s = await snap();
  check(s.params === 1 && JSON.stringify(s.sliderDisabled) === '[false]', 'slider works again once the code is valid', s.sliderDisabled);
  check(s.playDisabled === true && s.nextDisabled === false, 'Play is disabled on a run that is already done', { play: s.playDisabled, next: s.nextDisabled });
}

let failed = false;
try {
  await main();
} catch (e) {
  failed = true;
  console.error('\n' + (e && e.stack || e));
}

try { if (ws) ws.close(); } catch {}
if (browser && browser.pid) {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(browser.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try { browser.kill('SIGKILL'); } catch {}
  }
}
if (server) await new Promise(resolve => server.close(resolve));
for (const dir of [tmp, profile]) {
  if (!dir) continue;
  try { await fs.rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }); } catch {}
}

if (failed) process.exit(1);
console.log(`\nSmoke test passed: ${passed} checks.`);
