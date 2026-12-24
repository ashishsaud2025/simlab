const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Engine = require('../engine.js');
globalThis.Kit = require('../lib/kit.js');
globalThis.GitStory = require('../lib/git-story.js');
const { evaluate, validate, initParams, createRun, stepRun, makeRand } = Engine.core;

const COUNTER = `
Engine.register({
  name: 'Counter',
  params: [{ key: 'step', label: 'Step size', min: 1, max: 5, step: 1, value: 2 }],
  init(p, rand) { return { state: { n: 0, r: rand() }, note: 'start' }; },
  step(s, p) { return { state: { n: s.n + p.step, r: s.r }, note: 'n=' + (s.n + p.step), done: s.n + p.step >= 6 }; }
});
`;

const baseDef = () => ({
  name: 'Demo',
  init: () => ({ state: {} }),
  step: s => ({ state: { ...s } })
});

test('evaluate returns a registered sim', () => {
  const out = evaluate(COUNTER);
  assert.equal(out.error, undefined);
  assert.equal(out.def.name, 'Counter');
  assert.equal(typeof out.def.step, 'function');
});

test('evaluate reports syntax, runtime and registration errors without throwing', () => {
  assert.match(evaluate('Engine.register({').error, /^Code error:/);
  assert.match(evaluate("throw new Error('boom')").error, /boom/);
  assert.match(evaluate('const x = 1;').error, /No sim found/);
  assert.match(evaluate(COUNTER + COUNTER).error, /one sim per file/);
  assert.match(evaluate('Engine.register({ name: "x" })').error, /init/);
});

test('validate checks shape and optional blocks', () => {
  assert.ok(validate(null));
  assert.ok(validate({}));
  assert.ok(validate({ ...baseDef(), name: '  ' }));
  assert.ok(validate({ ...baseDef(), init: 5 }));
  assert.ok(validate({ ...baseDef(), step: null }));
  for (const k of ['draw', 'drawSide', 'readout', 'math']) {
    assert.equal(validate({ ...baseDef(), [k]: () => {} }), null, k);
    assert.ok(validate({ ...baseDef(), [k]: 1 }), k);
  }
  assert.equal(validate({ ...baseDef(), animated: true }), null);
  assert.equal(validate({ ...baseDef(), animated: false }), null);
  assert.ok(validate({ ...baseDef(), animated: 'yes' }));
  assert.equal(validate(baseDef()), null);
});

test('validate checks params', () => {
  const withParams = params => ({ ...baseDef(), params });
  const good = { key: 'k', label: 'K', min: 1, max: 5, step: 1, value: 2 };
  assert.equal(validate(withParams([good])), null);
  assert.ok(validate(withParams('nope')));
  assert.ok(validate(withParams([null])));
  assert.ok(validate(withParams([{ ...good, key: '' }])));
  assert.ok(validate(withParams([{ ...good, label: '' }])));
  for (const f of ['min', 'max', 'step', 'value']) {
    assert.ok(validate(withParams([{ ...good, [f]: NaN }])), f);
    assert.ok(validate(withParams([{ ...good, [f]: '1' }])), f);
  }
  assert.ok(validate(withParams([good, { ...good }])));
  assert.ok(validate(withParams([{ ...good, min: 9 }])));
  assert.ok(validate(withParams([{ ...good, step: 0 }])));
  assert.ok(validate(withParams([{ ...good, value: 99 }])));
});

test('initParams keeps matching keys, clamps, drops unknown keys', () => {
  const def = {
    ...baseDef(),
    params: [
      { key: 'a', label: 'A', min: 0, max: 10, step: 1, value: 5 },
      { key: 'b', label: 'B', min: 0, max: 1, step: 0.1, value: 0.5 }
    ]
  };
  assert.deepEqual(initParams(def, { a: 99, gone: 1 }), { a: 10, b: 0.5 });
  assert.deepEqual(initParams(def, { a: -4, b: 0.2 }), { a: 0, b: 0.2 });
  assert.deepEqual(initParams(def, null), { a: 5, b: 0.5 });
  assert.deepEqual(initParams(baseDef(), { a: 1 }), {});
});

test('createRun builds initial history and copies params', () => {
  const def = evaluate(COUNTER).def;
  const params = { step: 2 };
  const res = createRun(def, 7, params);
  assert.equal(res.error, undefined);
  params.step = 99;
  const run = res.run;
  assert.equal(run.history.length, 1);
  assert.equal(run.at, 0);
  assert.equal(run.errored, false);
  assert.equal(run.history[0].note, 'start');
  assert.equal(run.params.step, 2);
  assert.equal(run.seed, 7);
});

test('createRun reports init errors', () => {
  const bad = { ...baseDef(), init() { throw new Error('boom'); } };
  assert.match(createRun(bad, 1, {}).error, /init error: boom/);
  assert.match(createRun({ ...baseDef(), init: () => null }, 1, {}).error, /init must return/);
  assert.match(createRun({ ...baseDef(), init: () => ({ note: 'x' }) }, 1, {}).error, /init must return/);
});

test('stepRun advances history and respects done', () => {
  const def = evaluate(COUNTER).def;
  const run = createRun(def, 1, { step: 2 }).run;
  assert.deepEqual(stepRun(run), { ok: true });
  assert.equal(run.history.length, 2);
  assert.equal(run.at, 1);
  assert.equal(run.history[1].note, 'n=2');
  stepRun(run);
  stepRun(run);
  assert.equal(run.at, 3);
  assert.equal(run.history[3].done, true);
  assert.equal(run.history[3].state.n, 6);
  assert.deepEqual(stepRun(run), { ok: true, done: true });
  assert.equal(run.history.length, 4);
});

test('stepRun catches throws and bad return shapes without touching history', () => {
  let calls = 0;
  const def = {
    ...baseDef(),
    init: () => ({ state: { n: 0 }, note: '' }),
    step(s) {
      calls++;
      if (calls === 1) throw new Error('boom');
      return undefined;
    }
  };
  const run = createRun(def, 1, {}).run;
  const res = stepRun(run);
  assert.equal(res.ok, false);
  assert.match(res.error, /step error: boom/);
  assert.equal(run.errored, true);
  assert.equal(run.history.length, 1);
  assert.equal(run.at, 0);
  const res2 = stepRun(run);
  assert.equal(res2.ok, false);
  assert.match(res2.error, /step must return/);
});

test('seeded runs replay exactly; a new seed differs', () => {
  const a = makeRand(42), b = makeRand(42), c = makeRand(43);
  const seqA = Array.from({ length: 8 }, a);
  assert.deepEqual(seqA, Array.from({ length: 8 }, b));
  assert.notDeepEqual(seqA, Array.from({ length: 8 }, c));

  const def = {
    ...baseDef(),
    init: (p, rand) => ({ state: { x: rand() }, note: '' }),
    step: (s, p, rand) => ({ state: { x: rand() }, note: '' })
  };
  const runOnce = seed => {
    const run = createRun(def, seed, {}).run;
    stepRun(run); stepRun(run);
    return run.history.map(f => f.state.x);
  };
  assert.deepEqual(runOnce(5), runOnce(5));
  assert.notDeepEqual(runOnce(5), runOnce(6));
});

test('existing sim files evaluate and run unchanged', () => {
  const dir = path.join(__dirname, '..', 'sims');
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.js'))) {
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    const out = evaluate(source);
    assert.equal(out.error, undefined, file + ': ' + out.error);
    const params = initParams(out.def, {});
    const res = createRun(out.def, 1, params);
    assert.equal(res.error, undefined, file + ': ' + res.error);
    const run = res.run;
    for (let i = 0; i < 4 && !run.history[run.at].done; i++) {
      const step = stepRun(run);
      assert.equal(step.ok, true, file + ': ' + step.error);
    }
    assert.ok(run.history.length > 1, file + ' should step at least once');
  }
});
