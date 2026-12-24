#!/usr/bin/env node
'use strict';
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');

const NAME_RE = /^[a-z][a-z0-9-]{0,39}$/;
const MAX_BODY = 2 * 1024 * 1024;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store'
  });
  res.end(data);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0, tooBig = false;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY) { tooBig = true; chunks.length = 0; return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooBig) return reject(Object.assign(new Error('Request body is too large.'), { status: 413 }));
      let parsed;
      try {
        parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return reject(Object.assign(new Error('Body must be JSON.'), { status: 400 }));
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return reject(Object.assign(new Error('Body must be a JSON object.'), { status: 400 }));
      }
      resolve(parsed);
    });
    req.on('error', reject);
  });
}

const badName = res => sendJson(res, 400, {
  error: 'Invalid sim name. Use lowercase letters, digits and hyphens, starting with a letter (max 40).'
});

function createServer({ rootDir = __dirname } = {}) {
  const root = path.resolve(rootDir);
  const simsDir = path.join(root, 'sims');
  const starterPath = path.join(root, 'templates', 'starter.js');
  const relFile = name => 'sims/' + name + '.js';
  const simFile = name => path.join(simsDir, name + '.js');

  async function listSims(res) {
    let entries;
    try {
      entries = await fs.readdir(simsDir, { withFileTypes: true });
    } catch (e) {
      if (e.code === 'ENOENT') return sendJson(res, 200, { sims: [] });
      throw e;
    }
    const sims = entries
      .filter(e => e.isFile() && e.name.endsWith('.js'))
      .map(e => e.name.slice(0, -3))
      .filter(name => NAME_RE.test(name))
      .sort()
      .map(name => ({ name, file: relFile(name) }));
    sendJson(res, 200, { sims });
  }

  async function getSim(res, name) {
    let source;
    try {
      source = await fs.readFile(simFile(name), 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') return sendJson(res, 404, { error: `No sim named "${name}".` });
      throw e;
    }
    sendJson(res, 200, { name, source });
  }

  async function putSim(req, res, name) {
    const body = await readJson(req);
    if (typeof body.source !== 'string') return sendJson(res, 400, { error: 'Body needs a string "source".' });
    await fs.mkdir(simsDir, { recursive: true });
    const target = simFile(name);
    const salt = Math.random().toString(36).slice(2, 10);
    const tmp = path.join(simsDir, `.${name}.${process.pid}.${Date.now()}.${salt}.tmp`);
    await fs.writeFile(tmp, body.source, 'utf8');
    try {
      await fs.rename(tmp, target);
    } catch (e) {
      await fs.rm(tmp, { force: true });
      throw e;
    }
    sendJson(res, 200, { name, file: relFile(name) });
  }

  async function createSim(req, res) {
    const body = await readJson(req);
    const name = body.name;
    if (typeof name !== 'string' || !NAME_RE.test(name)) return badName(res);
    let starter;
    try {
      starter = await fs.readFile(starterPath, 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') return sendJson(res, 500, { error: 'Starter template is missing (templates/starter.js).' });
      throw e;
    }
    await fs.mkdir(simsDir, { recursive: true });
    try {
      await fs.writeFile(simFile(name), starter, { encoding: 'utf8', flag: 'wx' });
    } catch (e) {
      if (e.code === 'EEXIST') return sendJson(res, 409, { error: `A sim named "${name}" already exists.` });
      throw e;
    }
    sendJson(res, 201, { name, file: relFile(name) });
  }

  async function handleApi(req, res, pathname) {
    if (pathname === '/api/sims') {
      if (req.method === 'GET') return listSims(res);
      if (req.method === 'POST') return createSim(req, res);
      return sendJson(res, 405, { error: 'Method not allowed.' });
    }
    if (pathname.startsWith('/api/sims/')) {
      let name;
      try {
        name = decodeURIComponent(pathname.slice('/api/sims/'.length));
      } catch {
        return badName(res);
      }
      if (!NAME_RE.test(name)) return badName(res);
      if (req.method === 'GET') return getSim(res, name);
      if (req.method === 'PUT') return putSim(req, res, name);
      return sendJson(res, 405, { error: 'Method not allowed.' });
    }
    sendJson(res, 404, { error: 'Not found.' });
  }

  async function serveStatic(req, res, pathname) {
    let rel;
    try {
      rel = decodeURIComponent(pathname);
    } catch {
      return sendJson(res, 400, { error: 'Bad path.' });
    }
    if (rel === '/' || rel === '') rel = '/index.html';
    const parts = rel.split(/[\\/]+/).filter(Boolean);
    if (parts.some(p => p.startsWith('.') || p.includes('\0') || p.includes(':'))) {
      return sendJson(res, 404, { error: 'Not found.' });
    }
    const file = path.resolve(root, ...parts);
    if (file !== root && !file.startsWith(root + path.sep)) {
      return sendJson(res, 404, { error: 'Not found.' });
    }
    let data;
    try {
      const stat = await fs.stat(file);
      if (!stat.isFile()) return sendJson(res, 404, { error: 'Not found.' });
      data = await fs.readFile(file);
    } catch {
      return sendJson(res, 404, { error: 'Not found.' });
    }
    const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': data.length,
      'Cache-Control': 'no-store'
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  }

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      const pathname = url.pathname;
      if (pathname === '/api' || pathname.startsWith('/api/')) return await handleApi(req, res, pathname);
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return sendJson(res, 405, { error: 'Method not allowed.' });
      }
      await serveStatic(req, res, pathname);
    } catch (e) {
      if (!res.headersSent) sendJson(res, e.status || 500, { error: e.status ? e.message : 'Server error: ' + e.message });
      else res.end();
    }
  });
}

if (require.main === module) {
  const port = process.env.PORT ? Number(process.env.PORT) : 4173;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error('PORT must be an integer from 0 to 65535.');
    process.exit(1);
  }
  const server = createServer({ rootDir: __dirname });
  server.on('error', e => {
    if (e.code === 'EADDRINUSE') console.error(`Port ${port} is already in use. Try another one, e.g. PORT=4180 node server.js`);
    else console.error(e.message);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`SimLab is running at http://127.0.0.1:${server.address().port}`);
    console.log('Open that address in your browser. Press Ctrl+C to stop.');
  });
}

module.exports = { createServer, NAME_RE };
