const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createServer, NAME_RE } = require('../server.js');

let root, server, base;

before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'simlab-server-'));
  await fs.mkdir(path.join(root, 'sims'), { recursive: true });
  await fs.mkdir(path.join(root, 'templates'), { recursive: true });
  await fs.mkdir(path.join(root, '.git'), { recursive: true });
  await fs.writeFile(path.join(root, 'sims', 'b-two.js'), '// b\n');
  await fs.writeFile(path.join(root, 'sims', 'a-one.js'), '// a\n');
  await fs.writeFile(path.join(root, 'sims', 'notes.txt'), 'not a sim');
  await fs.writeFile(path.join(root, 'templates', 'starter.js'), '// starter\n');
  await fs.writeFile(path.join(root, 'index.html'), '<!doctype html><title>fixture</title>');
  await fs.writeFile(path.join(root, 'style.css'), 'body{}');
  await fs.writeFile(path.join(root, '.git', 'config'), 'top-secret-value');
  server = createServer({ rootDir: root });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  await fs.rm(root, { recursive: true, force: true });
});

const api = (p, opts) => fetch(base + p, opts);
const send = (p, method, body) => api(p, {
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
});

test('lists only .js sims, sorted by name', async () => {
  const r = await api('/api/sims');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^application\/json/);
  assert.deepEqual(await r.json(), {
    sims: [
      { name: 'a-one', file: 'sims/a-one.js' },
      { name: 'b-two', file: 'sims/b-two.js' }
    ]
  });
});

test('gets a sim source', async () => {
  const r = await api('/api/sims/a-one');
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { name: 'a-one', source: '// a\n' });
});

test('unknown sim is 404', async () => {
  const r = await api('/api/sims/nope');
  assert.equal(r.status, 404);
  assert.match((await r.json()).error, /nope/);
});

test('PUT creates then overwrites a sim on disk', async () => {
  let r = await send('/api/sims/new-sim', 'PUT', { source: 'v1\n' });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { name: 'new-sim', file: 'sims/new-sim.js' });
  assert.equal(await fs.readFile(path.join(root, 'sims', 'new-sim.js'), 'utf8'), 'v1\n');

  r = await send('/api/sims/new-sim', 'PUT', { source: 'v2\n' });
  assert.equal(r.status, 200);
  assert.equal(await fs.readFile(path.join(root, 'sims', 'new-sim.js'), 'utf8'), 'v2\n');

  r = await api('/api/sims/new-sim');
  assert.deepEqual(await r.json(), { name: 'new-sim', source: 'v2\n' });
});

test('POST creates from starter and rejects duplicates', async () => {
  let r = await send('/api/sims', 'POST', { name: 'fresh' });
  assert.equal(r.status, 201);
  assert.deepEqual(await r.json(), { name: 'fresh', file: 'sims/fresh.js' });
  assert.equal(await fs.readFile(path.join(root, 'sims', 'fresh.js'), 'utf8'), '// starter\n');

  r = await send('/api/sims', 'POST', { name: 'fresh' });
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /fresh/);

  r = await send('/api/sims', 'POST', { name: 'a-one' });
  assert.equal(r.status, 409);
});

test('invalid names are rejected with 400 everywhere', async () => {
  const bad = ['Bad', '-x', 'x_1', 'a/b', '../x', 'a'.repeat(41), '1abc', '', 'has space'];
  for (const name of bad) {
    assert.equal(NAME_RE.test(name), false, `expected ${JSON.stringify(name)} to be invalid`);
  }
  let dot = await api('/api/sims/%2e%2e');
  assert.ok([400, 404].includes(dot.status), `dot segment gave ${dot.status}`);
  for (const raw of ['Bad', '-x', 'x_1', '..%2Fescape', 'a'.repeat(41)]) {
    let r = await api('/api/sims/' + raw);
    assert.equal(r.status, 400, `GET ${raw}`);
    r = await send('/api/sims/' + raw, 'PUT', { source: 'x' });
    assert.equal(r.status, 400, `PUT ${raw}`);
  }
  let r = await send('/api/sims', 'POST', { name: 'Bad Name' });
  assert.equal(r.status, 400);
  r = await send('/api/sims', 'POST', { name: 42 });
  assert.equal(r.status, 400);
  await assert.rejects(fs.access(path.join(root, 'escape.js')));
  await assert.rejects(fs.access(path.join(root, 'sims', '..', 'escape.js')));
});

test('malformed or wrongly shaped bodies are 400', async () => {
  let r = await api('/api/sims/x', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{nope' });
  assert.equal(r.status, 400);
  r = await send('/api/sims/x', 'PUT', { source: 42 });
  assert.equal(r.status, 400);
  r = await send('/api/sims/x', 'PUT', [1, 2]);
  assert.equal(r.status, 400);
  r = await send('/api/sims/x', 'PUT', {});
  assert.equal(r.status, 400);
  r = await api('/api/sims/x', { method: 'PUT', body: 'null' });
  assert.equal(r.status, 400);
});

test('oversized body is 413', async () => {
  const r = await api('/api/sims/big', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source: 'x'.repeat(2 * 1024 * 1024 + 10) })
  });
  assert.equal(r.status, 413);
  await assert.rejects(fs.access(path.join(root, 'sims', 'big.js')));
});

test('unknown API routes and methods', async () => {
  let r = await api('/api/nope');
  assert.equal(r.status, 404);
  r = await api('/api/sims/a-one', { method: 'DELETE' });
  assert.equal(r.status, 405);
  r = await api('/api/sims', { method: 'PATCH' });
  assert.equal(r.status, 405);
});

test('serves static files with content types', async () => {
  let r = await api('/');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^text\/html/);
  assert.match(await r.text(), /fixture/);

  r = await api('/style.css');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^text\/css/);

  r = await api('/missing.js');
  assert.equal(r.status, 404);

  r = await fetch(base + '/style.css', { method: 'HEAD' });
  assert.equal(r.status, 200);
  assert.equal(await r.text(), '');
});

test('refuses dotfiles and traversal in static paths', async () => {
  for (const p of ['/.git/config', '/%2e%2e/secret', '/..%2fsecret', '/%2egit/config', '/sims/..%5c..%5csecret']) {
    const r = await api(p);
    assert.ok([400, 403, 404].includes(r.status), `${p} -> ${r.status}`);
    const text = await r.text();
    assert.doesNotMatch(text, /top-secret-value/, p);
  }
});
