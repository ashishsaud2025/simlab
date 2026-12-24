const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const G = require('../lib/git-story.js');
const Kit = require('../lib/kit.js');
const Engine = require('../engine.js');

const init = (extra = {}) => G.initialState({ files: ['README.md', 'app.js'], ...extra });

function play(story, config = {}) {
  const s0 = init(config);
  let s = s0;
  const states = [s0];
  for (const verb of story) {
    s = G.apply(s, verb);
    states.push(s);
  }
  return states;
}

test('initialState: one commit, main and HEAD on it, clean files', () => {
  const s = init();
  assert.equal(s.commits.length, 1);
  assert.equal(s.head, 'main');
  assert.equal(s.branches.main, s.commits[0].h);
  assert.deepEqual(s.files.map(f => f.status), ['clean', 'clean']);
  assert.deepEqual(s.staged, []);
  assert.equal(s.merge, null);
  assert.ok(s.command.length >= 2);
  assert.match(s.note, /snapshot/i);
});

test('edit, stage and commit: the snapshot moves main and clears staging', () => {
  const [s0, s1, s2, s3] = play([
    G.edit('app.js', 'add a form'),
    G.stage('app.js'),
    G.commit('Add form')
  ]);
  assert.equal(s1.files.find(f => f.name === 'app.js').status, 'modified');
  assert.equal(s1.lastAction.kind, 'edit');
  assert.deepEqual(s2.staged, ['app.js']);
  assert.equal(s2.lastAction.kind, 'stage');

  const c = s3.commits[1];
  assert.equal(s3.commits.length, 2);
  assert.equal(c.msg, 'Add form');
  assert.deepEqual(c.parents, [s0.commits[0].h]);
  assert.deepEqual(c.touched, ['app.js']);
  assert.equal(s3.branches.main, c.h);
  assert.deepEqual(s3.staged, []);
  assert.equal(s3.files.find(f => f.name === 'app.js').status, 'clean');
  assert.match(c.h, /^[0-9a-f]{4}$/);
  assert.ok(s3.command.some(l => l.includes('git commit -m "Add form"')));
  assert.ok(s3.note.includes(c.h));
});

test('branch and switchTo move the branch label and HEAD', () => {
  const s = play([
    G.edit('app.js', 'x'), G.stage('app.js'), G.commit('One'),
    G.branch('feature/validation'),
    G.edit('app.js', 'y'), G.stage('app.js'), G.commit('Two')
  ]);
  const end = s[s.length - 1];
  assert.equal(s[4].head, 'feature/validation');
  assert.equal(s[4].branches['feature/validation'], s[3].branches.main);
  assert.equal(end.branches.main, s[3].branches.main);
  assert.notEqual(end.branches['feature/validation'], end.branches.main);
  assert.equal(end.commits.find(c => c.h === end.branches['feature/validation']).parents[0], end.branches.main);

  const s0 = init();
  assert.equal(s0.head, 'main');
  const s1 = G.apply({ ...s0, branches: { ...s0.branches, other: s0.commits[0].h } }, G.switchTo('other'));
  assert.equal(s1.head, 'other');
  assert.equal(s1.lastAction.kind, 'switch');
  assert.equal(s1.lastAction.from, 'main');
  assert.equal(s1.lastAction.to, 'other');
  assert.equal(G.apply(s1, G.switchTo('main')).head, 'main');
});

test('merge with the same file edited on both sides pauses for a conflict', () => {
  const states = play([
    G.branch('feature'),
    G.edit('app.js', 'feature work'), G.stage('app.js'), G.commit('Feature work'),
    G.switchTo('main'),
    G.edit('app.js', 'main work'), G.stage('app.js'), G.commit('Main work'),
    G.switchTo('feature'),
    G.merge('main')
  ]);
  const conflict = states[states.length - 1];
  assert.equal(conflict.lastAction.kind, 'conflict');
  assert.equal(conflict.lastAction.file, 'app.js');
  assert.equal(conflict.files.find(f => f.name === 'app.js').status, 'conflict');
  assert.deepEqual(conflict.staged, []);
  assert.ok(conflict.merge);
  assert.equal(conflict.merge.from, 'main');
  assert.equal(conflict.merge.into, 'feature');
  assert.equal(conflict.merge.resolved, false);
  const commitsBefore = conflict.commits.length;

  const resolved = G.apply(conflict, G.resolve('app.js'));
  assert.equal(resolved.lastAction.kind, 'resolve');
  assert.equal(resolved.merge.resolved, true);
  assert.equal(resolved.files.find(f => f.name === 'app.js').status, 'clean');
  assert.deepEqual(resolved.staged, ['app.js']);

  const merged = G.apply(resolved, G.commit("Merge branch 'main' into feature"));
  assert.equal(merged.commits.length, commitsBefore + 1);
  const c = merged.commits[merged.commits.length - 1];
  assert.equal(c.parents.length, 2);
  assert.equal(merged.lastAction.merge, true);
  assert.equal(merged.branches.feature, c.h);
  assert.equal(merged.merge, null);
  assert.deepEqual(merged.staged, []);
  assert.deepEqual(c.parents, [conflict.branches.feature, conflict.branches.main]);
});

test('merge of diverged work in different files happens automatically', () => {
  const states = play([
    G.branch('feature'),
    G.edit('app.js', 'feature work'), G.stage('app.js'), G.commit('Feature work'),
    G.switchTo('main'),
    G.edit('README.md', 'docs'), G.stage('README.md'), G.commit('Docs'),
    G.merge('feature')
  ]);
  const merged = states[states.length - 1];
  const c = merged.commits[merged.commits.length - 1];
  assert.equal(merged.lastAction.kind, 'commit');
  assert.equal(merged.lastAction.merge, true);
  assert.equal(c.parents.length, 2);
  assert.equal(merged.merge, null);
  assert.match(c.msg, /Merge branch 'feature' into main/);
});

test('fast-forward slides the label and needs no new commit; repeated merge is a no-op', () => {
  const states = play([
    G.branch('feature'),
    G.edit('app.js', 'work'), G.stage('app.js'), G.commit('Work'),
    G.switchTo('main'),
    G.merge('feature')
  ]);
  const ff = states[states.length - 1];
  assert.equal(ff.lastAction.kind, 'fast-forward');
  assert.equal(ff.commits.length, 2);
  assert.equal(ff.branches.main, ff.branches.feature);
  assert.ok(ff.command.some(l => l.includes('fast-forward')));
  assert.match(ff.note, /Fast-forward/);

  const again = G.apply(ff, G.merge('feature'));
  assert.equal(again.lastAction.kind, 'up-to-date');
  assert.equal(again.branches.main, ff.branches.main);
  assert.equal(again.commits.length, ff.commits.length);
});

test('stories reject unknown files, branches and verbs with clear messages', () => {
  const s0 = init();
  assert.throws(() => G.apply(s0, G.edit('nope.js', 'x')), /no file named "nope\.js"/);
  assert.throws(() => G.apply(s0, G.stage('nope.js')), /no file named "nope\.js"/);
  assert.throws(() => G.apply(s0, G.switchTo('ghost')), /no branch named "ghost"/);
  assert.throws(() => G.apply(s0, G.merge('ghost')), /no branch named "ghost"/);
  assert.throws(() => G.apply(s0, G.branch('main')), /already exists/);
  assert.throws(() => G.apply(s0, { kind: 'teleport' }), /Unknown story verb/);
});

test('the version-control sim is a plain-English story that runs to the end', () => {
  globalThis.GitStory = G;
  const file = path.join(__dirname, '..', 'sims', 'version-control.js');
  const source = fs.readFileSync(file, 'utf8');
  const out = Engine.core.evaluate(source);
  assert.equal(out.error, undefined, out.error);
  const def = out.def;
  assert.equal(def.animated, true);

  const run = Engine.core.createRun(def, 1, {}).run;
  let steps = 0, conflictAt = null, mergeAt = null, ffAt = null;
  while (!run.history[run.at].done && steps < 50) {
    const res = Engine.core.stepRun(run);
    assert.equal(res.ok, true, res.error);
    steps++;
    const f = run.history[run.at];
    const a = f.state.lastAction.kind;
    if (a === 'conflict') conflictAt = steps;
    if (a === 'commit' && f.state.lastAction.merge) mergeAt = steps;
    if (a === 'fast-forward') ffAt = steps;
    assert.ok(f.note.length > 0, 'step ' + steps + ' has a note');
    assert.ok(f.state.command.length > 0, 'step ' + steps + ' has command lines');
    const cards = def.readout(f.state);
    assert.ok(cards.length >= 3 && cards.every(c => c.label && c.value !== undefined));
  }
  assert.equal(steps, 20);
  assert.equal(conflictAt, 16);
  assert.equal(mergeAt, 18);
  assert.equal(ffAt, 20);
  const end = run.history[run.at].state;
  assert.equal(end.branches.main, end.branches['feature/validation']);
  assert.equal(end.commits.length, 6);
  assert.equal(end.commits[5].parents.length, 2);
});

test('Kit: animation helpers have sane static and motion values', () => {
  assert.equal(Kit.anim(null, 0.5), 1);
  assert.equal(Kit.anim({ t: 0, reducedMotion: true }, 0.5), 1);
  assert.equal(Kit.anim({ t: 0, reducedMotion: false }, 0.5), 0);
  assert.equal(Kit.anim({ t: 1, reducedMotion: false }, 0.5), 1);
  assert.ok(Math.abs(Kit.anim({ t: 0.25, reducedMotion: false }, 0.5) - 0.875) < 1e-9);
  assert.equal(Kit.anim({ t: 0.1, reducedMotion: false }, 0.5, 0.2), 0);
  const st = { t: 0.3, reducedMotion: false };
  assert.equal(Kit.stagger(st, 2, { delay: 0.1, gap: 0.1, duration: 0.5 }), 0);
  assert.equal(Kit.stagger({ t: 0.8, reducedMotion: false }, 2, { delay: 0.1, gap: 0.1, duration: 0.5 }), 1);
  assert.equal(Kit.stagger(st, 0, { delay: 0, gap: 0.1, duration: 0.2 }), 1);
  for (let i = 0; i < 20; i++) {
    const b = Kit.breathe(i * 0.37, 2.4);
    assert.ok(b >= 0 && b <= 1);
    const p = Kit.phase(i * 0.37, 2.4);
    assert.ok(p >= 0 && p < 1);
    for (const ease of Object.keys(Kit.EASES)) assert.ok(Number.isFinite(Kit.EASES[ease](i / 20)));
  }
  assert.equal(Kit.alpha('#ff0000', 0.5), 'rgba(255,0,0,0.5)');
  assert.equal(Kit.mix('#000000', '#ffffff', 0.5), 'rgb(128,128,128)');
  const a = Kit.curvePoint({ x: 0, y: 0 }, { x: 100, y: 50 }, 0);
  const b = Kit.curvePoint({ x: 0, y: 0 }, { x: 100, y: 50 }, 1);
  assert.deepEqual([a.x, a.y, b.x, b.y], [0, 0, 100, 50]);
});
