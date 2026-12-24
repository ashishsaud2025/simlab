(function (root, factory) {
  const GitStory = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = GitStory;
  root.GitStory = GitStory;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const edit = (file, what) => ({ kind: 'edit', file, what });
  const stage = file => ({ kind: 'stage', file });
  const commit = message => ({ kind: 'commit', message });
  const branch = name => ({ kind: 'branch', name });
  const switchTo = name => ({ kind: 'switch', name });
  const merge = name => ({ kind: 'merge', name });
  const resolve = file => ({ kind: 'resolve', file });

  const laneOf = name => (name === 'main' ? 0 : 1);

  function hashFor(text, n) {
    let h = (0x811c9dc5 ^ Math.imul(n + 1, 0x9e3779b1)) >>> 0;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h ^= h >>> 12;
    return (h >>> 0).toString(16).padStart(8, '0').slice(0, 4);
  }

  function clone(s) {
    return {
      ...s,
      commits: s.commits.map(c => ({ ...c, parents: [...c.parents], touched: [...c.touched] })),
      branches: { ...s.branches },
      files: s.files.map(f => ({ ...f })),
      staged: [...s.staged],
      merge: s.merge ? { ...s.merge } : null,
      command: [...s.command],
      lastAction: s.lastAction ? { ...s.lastAction } : { kind: 'init' }
    };
  }

  const findCommit = (s, h) => s.commits.find(c => c.h === h);

  function ancestors(s, h) {
    const seen = new Set(), stack = [h];
    while (stack.length) {
      const id = stack.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      const c = findCommit(s, id);
      if (c) for (const p of c.parents) stack.push(p);
    }
    return seen;
  }

  function changedSince(s, base, tip) {
    const out = new Set(), seen = new Set(), stack = [tip];
    while (stack.length) {
      const id = stack.pop();
      if (id === base || seen.has(id)) continue;
      seen.add(id);
      const c = findCommit(s, id);
      if (!c) continue;
      for (const f of c.touched) out.add(f);
      for (const p of c.parents) stack.push(p);
    }
    return [...out];
  }

  function commonAncestor(s, a, b) {
    const inB = ancestors(s, b), q = [a], seen = new Set();
    while (q.length) {
      const id = q.shift();
      if (inB.has(id)) return id;
      if (seen.has(id)) continue;
      seen.add(id);
      const c = findCommit(s, id);
      if (c) q.push(...c.parents);
    }
    return null;
  }

  function addCommit(s, message, mergeFrom) {
    const name = s.head;
    const parents = mergeFrom ? [s.branches[name], s.branches[mergeFrom]] : [s.branches[name]];
    let salt = s.commits.length;
    let h = hashFor(message + parents.join(''), salt);
    while (findCommit(s, h)) h = hashFor(message + parents.join(''), ++salt);
    const files = [...s.staged];
    const c = { h, msg: message, parents, touched: files, lane: laneOf(name) };
    s.commits.push(c);
    s.branches[name] = h;
    for (const f of s.files) f.status = 'clean';
    s.staged = [];
    s.merge = null;
    return { commit: c, files };
  }

  function initial(s) {
    const h = s.commits[0].h;
    return {
      label: `$ git log --oneline`,
      lines: [`${h}  ${s.commits[0].msg}   (HEAD → main)`]
    };
  }

  function apply(prev, verb) {
    const s = clone(prev);
    const set = (command, note, lastAction) => {
      s.command = command;
      s.note = note;
      s.lastAction = lastAction;
      return s;
    };

    switch (verb.kind) {
      case 'edit': {
        const f = s.files.find(x => x.name === verb.file);
        if (!f) throw new Error(`edit: no file named "${verb.file}"`);
        f.status = 'modified';
        s.staged = s.staged.filter(n => n !== verb.file);
        return set(
          [`edit ${verb.file}   (${verb.what})`],
          `Edited ${verb.file}: "${verb.what}". Not staged yet. Run git add ${verb.file}.`,
          { kind: 'edit', file: verb.file, what: verb.what }
        );
      }

      case 'stage': {
        const f = s.files.find(x => x.name === verb.file);
        if (!f) throw new Error(`stage: no file named "${verb.file}"`);
        f.status = 'clean';
        if (!s.staged.includes(verb.file)) s.staged.push(verb.file);
        return set(
          [`$ git add ${verb.file}`, `staging ← ${verb.file}   (a copy of the version for the next snapshot)`],
          `Staged ${verb.file}. It will be part of the next snapshot.`,
          { kind: 'stage', file: verb.file }
        );
      }

      case 'resolve': {
        const f = s.files.find(x => x.name === verb.file);
        if (!f) throw new Error(`resolve: no file named "${verb.file}"`);
        f.status = 'clean';
        if (!s.staged.includes(verb.file)) s.staged.push(verb.file);
        if (s.merge) s.merge.resolved = true;
        return set(
          [
            `edit ${verb.file}   (keep both changes, delete the <<<<<<< ======= >>>>>>> markers)`,
            `$ git add ${verb.file}`,
            `conflict resolved: staging ← ${verb.file}`
          ],
          `Kept both changes in ${verb.file} and staged it. Commit to finish the merge.`,
          { kind: 'resolve', file: verb.file }
        );
      }

      case 'commit': {
        const merging = s.merge && s.merge.resolved && s.merge.into === s.head ? s.merge : null;
        const branchName = s.head;
        const { commit: c, files } = addCommit(s, verb.message, merging ? merging.from : null);
        if (merging) {
          return set(
            [
              `$ git commit`,
              `merge commit ${c.h}   parents: [${c.parents[0]}, ${c.parents[1]}]   →   ${branchName} moves to ${c.h}`,
              '(git had already written the merge message)'
            ],
            `Merge commit ${c.h} has two parents: ${branchName} and ${merging.from}.`,
            { kind: 'commit', h: c.h, merge: true, files }
          );
        }
        return set(
          [
            `$ git commit -m "${verb.message}"`,
            `new snapshot ${c.h}   parent: ${c.parents[0]}   →   ${branchName} moves to ${c.h}`
          ],
          `Created snapshot ${c.h}. ${branchName} now points to it; the previous commit is unchanged.`,
          { kind: 'commit', h: c.h, merge: false, files }
        );
      }

      case 'branch': {
        const from = s.branches[s.head];
        if (s.branches[verb.name]) throw new Error(`branch: "${verb.name}" already exists`);
        s.branches[verb.name] = from;
        s.head = verb.name;
        return set(
          [`$ git switch -c ${verb.name}`, `new branch ${verb.name} → ${from}`, `HEAD → ${verb.name}`],
          `Created branch ${verb.name} at ${from} and switched to it.`,
          { kind: 'branch', name: verb.name }
        );
      }

      case 'switch': {
        if (!s.branches[verb.name]) throw new Error(`switch: no branch named "${verb.name}"`);
        const from = s.head;
        s.head = verb.name;
        const tip = s.branches[verb.name];
        return set(
          [`$ git switch ${verb.name}`, `HEAD → ${verb.name}`],
          `Switched to ${verb.name}. HEAD now points to ${verb.name} at ${tip}.`,
          { kind: 'switch', from, to: verb.name }
        );
      }

      case 'merge': {
        const name = verb.name;
        if (!s.branches[name]) throw new Error(`merge: no branch named "${name}"`);
        const ours = s.branches[s.head], theirs = s.branches[name];
        if (ancestors(s, ours).has(theirs)) {
          return set(
            [`$ git merge ${name}`, 'Already up to date.'],
            `${s.head} already contains ${name}. Nothing to merge.`,
            { kind: 'up-to-date', name }
          );
        }
        if (ancestors(s, theirs).has(ours)) {
          s.branches[s.head] = theirs;
          return set(
            [
              `$ git merge ${name}`,
              `${s.head} is behind ${theirs}, not diverged   →   fast-forward: moves ${s.head} to ${theirs}`,
              'no new commit needed'
            ],
            `Fast-forward: ${s.head} moved from ${ours} to ${theirs}. No new snapshot was needed.`,
            { kind: 'fast-forward', branch: s.head, fromHash: ours, toHash: theirs, fromName: name }
          );
        }
        const base = commonAncestor(s, ours, theirs);
        const oursTouched = changedSince(s, base, ours);
        const theirsTouched = changedSince(s, base, theirs);
        const conflictFile = theirsTouched.find(f => oursTouched.includes(f));
        if (conflictFile) {
          const f = s.files.find(x => x.name === conflictFile);
          if (f) f.status = 'conflict';
          s.staged = [];
          s.merge = { from: name, into: s.head, base, ours, theirs, file: conflictFile, resolved: false };
          return set(
            [
              `$ git merge ${name}`,
              `base ${base}   ours ${ours} (${s.head})   theirs ${theirs} (${name})`,
              `both sides changed ${conflictFile}   →   CONFLICT (content): Merge conflict in ${conflictFile}`
            ],
            `Both sides changed ${conflictFile} since ${base}. Merge paused; resolve ${conflictFile} and stage it.`,
            { kind: 'conflict', file: conflictFile, from: name }
          );
        }
        s.staged = [...new Set([...oursTouched, ...theirsTouched])];
        const { commit: c, files } = addCommit(s, `Merge branch '${name}' into ${s.head}`, name);
        return set(
          [`$ git merge ${name}`, `automatic merge   →   merge commit ${c.h}`],
          `The two sides changed different files. Git merged them automatically in ${c.h}.`,
          { kind: 'commit', h: c.h, merge: true, files }
        );
      }

      default:
        throw new Error(`Unknown story verb "${verb.kind}".`);
    }
  }

  function initialState(config) {
    const message = config.initialMessage || 'Initial commit';
    const h = hashFor(message, 0);
    const files = (config.files && config.files.length ? config.files : ['file.txt'])
      .map(name => ({ name, status: 'clean' }));
    const s = {
      n: 0,
      commits: [{ h, msg: message, parents: [], touched: [], lane: 0 }],
      branches: { main: h },
      head: 'main',
      files,
      staged: [],
      merge: null,
      command: [],
      note: '',
      lastAction: { kind: 'init' }
    };
    const first = initial(s);
    s.command = [first.label, ...first.lines];
    s.note = config.intro ||
      'Start with one snapshot on main. HEAD marks the branch you are on. Press Step.';
    return s;
  }

  const CARD = { y: 24, h: 577 };
  const HIST = { x: 24, w: 596 };
  const CHG = { x: 640, w: 336 };
  const GRAPH = { x0: 112, step: 80, lanes: [285, 440], r: 27 };
  const BOX = { x: 664, w: 288 };
  const WORK = { y: 88, h: 150 };
  const STAGE = { y: 282, h: 118 };
  const REPO = { y: 444, h: 128 };
  const ROW_H = 38;

  const stepFor = n => Math.min(GRAPH.step, (HIST.w - 64 - GRAPH.x0) / Math.max(1, n - 1));
  const shrinkFor = n => Math.min(1, stepFor(n) / 70);
  const gx = (i, n) => GRAPH.x0 + i * stepFor(n);
  const laneY = lane => GRAPH.lanes[lane] || GRAPH.lanes[0];

  function focusOf(a) {
    if (!a) return null;
    switch (a.kind) {
      case 'edit': case 'conflict': return 'working';
      case 'stage': case 'resolve': return 'staging';
      case 'commit': case 'branch': case 'switch': case 'merge': case 'fast-forward': case 'up-to-date': return 'history';
      default: return null;
    }
  }

  function pillHome(s, name) {
    const c = findCommit(s, s.branches[name]);
    const idx = s.commits.indexOf(c);
    const nodeY = laneY(c.lane);
    return { x: gx(idx, s.commits.length), y: name === 'main' ? nodeY - 60 : nodeY + 60, c };
  }

  function pillBox(pen, s, name) {
    const home = pillHome(s, name);
    const w = pen.measure(name, { size: 17, weight: 700 }) + 30;
    const head = name === s.head;
    const minX = HIST.x + 20 + w / 2 + (head ? 74 : 0);
    const maxX = HIST.x + HIST.w - 20 - w / 2;
    const cx = Kit.clamp(home.x, Math.min(minX, maxX), Math.max(minX, maxX));
    return { cx, cy: home.y, w, h: 36 };
  }

  function cubic(p0, p1, p2, p3, t) {
    const u = 1 - t;
    const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y };
  }

  function paintHistory(pen, s, motion, C, last, t, reduce, a0) {
    const intro = last.kind === 'init';
    const n = s.commits.length;
    const R = GRAPH.r * shrinkFor(n);
    const hashSize = 17 * shrinkFor(n);
    const laneColor = lane => (lane === 0 ? C.a : C.b);
    const nodeOf = c => ({ x: gx(s.commits.indexOf(c), n), y: laneY(c.lane) });

    for (const c of s.commits) {
      const to = nodeOf(c);
      c.parents.forEach((ph, pi) => {
        const p = findCommit(s, ph);
        if (!p) return;
        const from = nodeOf(p);
        const cross = pi > 0;
        const color = cross ? C.c : laneColor(c.lane);
        let prog = 1, flash = 0;
        if (intro) {
          prog = Kit.stagger(motion, s.commits.indexOf(c), { duration: 0.5, delay: 0.12, gap: 0.075, ease: 'inOut' });
        } else if (last.kind === 'commit' && c.h === last.h) {
          prog = Kit.anim(motion, 0.5, 0.4, 'inOut');
          flash = 1 - Kit.anim(motion, 0.9, 0.4, 'out');
        }
        if (prog <= 0.002) return;
        pen.curve(from, to, { color, width: 4.5, alpha: 0.85 * a0 * Math.min(1, prog * 1.6), progress: prog });
        if (flash > 0.02) {
          pen.curve(from, to, { color, width: 11, alpha: 0.32 * flash * a0, progress: prog, glow: color, glowBlur: 18 });
        }
        if (!reduce && prog >= 0.999) {
          const u = Kit.phase(t, 2.8, (s.commits.indexOf(c) * 0.23 + pi * 0.41) % 1);
          const pt = Kit.curvePoint(from, to, u);
          pen.circle(pt.x, pt.y, 3.3, { fill: color, alpha: 0.8 * Math.sin(Math.PI * u) * a0 });
        }
      });
    }

    for (const c of s.commits) {
      const idx = s.commits.indexOf(c), pos = nodeOf(c);
      let pop = 1;
      if (intro) pop = Kit.stagger(motion, idx, { duration: 0.42, delay: 0.1, gap: 0.08, ease: 'back' });
      else if (last.kind === 'commit' && c.h === last.h) pop = Kit.anim(motion, 0.44, 0.42, 'back');
      if (pop <= 0.002) continue;
      const color = c.parents.length > 1 ? C.c : laneColor(c.lane);
      if (last.kind === 'commit' && c.h === last.h) {
        const burst = Kit.anim(motion, 0.75, 0.5, 'out');
        if (burst < 1) {
          pen.circle(pos.x, pos.y, R + 8 + 30 * burst, { stroke: color, lineWidth: 3.5, alpha: (1 - burst) * 0.7 * a0 });
        }
      }
      const r = Math.max(1, R * pop);
      pen.circle(pos.x, pos.y, r, { fill: C.paper, stroke: color, lineWidth: 5 * Math.min(1, pop), shadow: 16, alpha: a0 });
      const ta = Kit.clamp((pop - 0.35) / 0.4) * a0;
      if (ta > 0.01) {
        pen.text(c.h, pos.x, pos.y + 1, { size: hashSize * Math.min(1, pop), weight: 700, mono: true, align: 'center', color: C.ink, alpha: ta });
      }
    }

    if (s.merge && !s.merge.resolved) {
      const ours = findCommit(s, s.merge.ours), theirs = findCommit(s, s.merge.theirs);
      const pop = Kit.anim(motion, 0.42, 0.3, 'back');
      if (ours && theirs && pop > 0.01) {
        const pulse = reduce ? 0.5 : Kit.breathe(t, 1.8);
        const op = nodeOf(ours), tp = nodeOf(theirs);
        for (const p of [op, tp]) {
          pen.circle(p.x, p.y, R + 9 + 2.5 * pulse, {
            stroke: C.b, lineWidth: 3.5, alpha: 0.85 * Kit.clamp(pop) * a0,
            glow: Kit.alpha(C.b, 0.35 + 0.4 * pulse), glowBlur: 16
          });
        }
        const mid = { x: (op.x + tp.x) / 2, y: (op.y + tp.y) / 2 };
        pen.pill(`conflict in ${s.merge.file}`, mid.x, mid.y, {
          size: 17, weight: 700, padX: 24, h: 40,
          fill: Kit.mix(C.paper, C.b, 0.2), stroke: C.b, lineWidth: 2.5, color: C.b,
          alpha: a0 * Kit.clamp(pop), scale: 0.6 + 0.4 * pop,
          glow: Kit.alpha(C.b, 0.45 + 0.4 * pulse), glowBlur: 16
        });
      }
    }

    const pills = {};
    for (const name of Object.keys(s.branches)) {
      const c = findCommit(s, s.branches[name]);
      if (!c) continue;
      const home = pillHome(s, name);
      const isHead = name === s.head;
      let x = home.x, y = home.y;
      let pop = 1;
      const ghosts = [];

      if (intro) pop = Kit.stagger(motion, s.commits.indexOf(c), { duration: 0.38, delay: 0.34, gap: 0.07, ease: 'back' });
      if (last.kind === 'branch' && name === last.name) pop = Kit.anim(motion, 0.38, 0.3, 'back');

      let slideFrom = null, slideDelay = 0.5, slideDur = 0.5;
      if (last.kind === 'commit' && isHead) {
        const fromC = findCommit(s, c.parents[0]);
        if (fromC) slideFrom = { x: gx(s.commits.indexOf(fromC), n), y: name === 'main' ? laneY(fromC.lane) - 60 : laneY(fromC.lane) + 60 };
      }
      if (last.kind === 'fast-forward' && name === last.branch) {
        const fromC = findCommit(s, last.fromHash);
        if (fromC) { slideFrom = { x: gx(s.commits.indexOf(fromC), n), y: name === 'main' ? laneY(fromC.lane) - 60 : laneY(fromC.lane) + 60 }; slideDelay = 0.12; slideDur = 0.65; }
      }
      if (slideFrom) {
        const p = Kit.anim(motion, slideDur, slideDelay, 'inOut');
        x = Kit.lerp(slideFrom.x, home.x, p); y = Kit.lerp(slideFrom.y, home.y, p);
        if (p > 0.01 && p < 0.999) {
          for (let j = 1; j <= 3; j++) {
            const gp = Kit.anim(motion, slideDur, slideDelay - j * 0.035, 'inOut');
            if (gp > 0.01) ghosts.push({ x: Kit.lerp(slideFrom.x, home.x, gp), y: Kit.lerp(slideFrom.y, home.y, gp), a: 0.13 * (1 - j / 4) });
          }
        }
      }

      const w = pen.measure(name, { size: 17, weight: 700 }) + 30;
      const minX = HIST.x + 20 + w / 2 + (isHead ? 74 : 0);
      const maxX = HIST.x + HIST.w - 20 - w / 2;
      x = Kit.clamp(x, Math.min(minX, maxX), Math.max(minX, maxX));
      pills[name] = { cx: x, cy: y, w, h: 36 };

      const col = laneColor(c.lane);
      const breathe = reduce ? 0.5 : Kit.breathe(t, 2.4);
      const style = {
        size: 17, weight: 700, padX: 15, h: 36,
        fill: Kit.mix(C.paper, col, isHead ? 0.22 : 0.08),
        stroke: Kit.alpha(col, isHead ? 0.95 : 0.45),
        lineWidth: isHead ? 2.8 : 2.2,
        color: isHead ? C.ink : Kit.mix(C.muted, C.ink, 0.55),
        glow: isHead ? Kit.alpha(col, 0.4 + 0.25 * breathe) : null,
        glowBlur: 15
      };
      for (const g of ghosts) pen.pill(name, g.x, g.y, { ...style, glow: null, alpha: g.a * a0 });
      pen.pill(name, x, y, { ...style, alpha: a0 * Kit.clamp(pop + 0.3), scale: Math.max(0.01, pop) });
    }

    const headBox = pills[s.head];
    if (headBox) {
      const tagW = pen.measure('HEAD', { size: 15, weight: 800 }) + 20;
      let tx = headBox.cx - headBox.w / 2 - 9 - tagW / 2;
      let ty = headBox.cy;
      let pop = intro ? Kit.anim(motion, 0.4, 0.78, 'back') : 1;
      let lift = 0;
      if ((last.kind === 'switch' || last.kind === 'branch') && motion && motion.prev) {
        const old = pillBox(pen, motion.prev, motion.prev.head);
        const oldTagX = old.cx - old.w / 2 - 9 - tagW / 2;
        const p = Kit.anim(motion, 0.55, 0.12, 'inOut');
        tx = Kit.lerp(oldTagX, tx, p);
        ty = Kit.lerp(old.cy, ty, p);
        lift = 26 * Math.sin(Math.PI * p);
      }
      if (pop > 0.01) {
        const breathe = reduce ? 0.5 : Kit.breathe(t, 2.4);
        pen.pill('HEAD', tx, ty - lift, {
          size: 15, weight: 800, padX: 10, h: 28, r: 10,
          fill: C.ink, stroke: null, color: C.paper,
          alpha: Kit.clamp(pop) * a0,
          scale: (0.6 + 0.4 * pop) * (1 + 0.35 * (lift / 26)),
          glow: Kit.alpha(C.a, 0.3 + 0.25 * breathe), glowBlur: 14
        });
      }
    }

    const legend = [
      { kind: 'node', label: 'snapshot' },
      { kind: 'branch', label: 'branch label' },
      { kind: 'head', label: 'HEAD: where you are' }
    ];
    const ly = CARD.y + CARD.h - 26;
    let lx = HIST.x + 32;
    const la = 0.8 * a0;
    for (const item of legend) {
      const tw = pen.measure(item.label, { size: 13, weight: 600 });
      if (item.kind === 'node') {
        pen.circle(lx + 8, ly, 8, { fill: C.paper, stroke: C.a, lineWidth: 2.5, alpha: la });
        lx += 24;
      } else if (item.kind === 'branch') {
        pen.card(lx, ly - 9, 26, 18, { r: 9, fill: Kit.mix(C.paper, C.b, 0.14), stroke: Kit.alpha(C.b, 0.6), lineWidth: 2, alpha: la });
        lx += 34;
      } else {
        pen.card(lx, ly - 9, 34, 18, { r: 6, fill: Kit.mix(C.ink, C.paper, 0.15), alpha: la });
        lx += 42;
      }
      pen.text(item.label, lx, ly + 1, { size: 13, weight: 600, color: C.muted, alpha: la });
      lx += tw + 26;
    }
  }

  function paintChanges(pen, s, motion, C, last, t, reduce, a0) {
    const intro = last.kind === 'init';
    const focus = focusOf(last);
    const emphasize = () => Kit.anim(motion, 0.35, 0.03);
    const emphWork = focus === 'working' ? emphasize() : 0;
    const emphStage = focus === 'staging' ? emphasize() : 0;
    const conflict = !!(s.merge && !s.merge.resolved);
    const breathe = reduce ? 0.5 : Kit.breathe(t, 2.4);

    function stageBox(top, h, title, hint, accent, emph) {
      const x = BOX.x, w = BOX.w;
      pen.card(x, top, w, h, {
        r: 16,
        fill: Kit.mix(C.paper, accent, 0.02 + 0.05 * emph),
        stroke: Kit.alpha(Kit.mix(C.line, accent, emph), 0.85 + 0.15 * emph),
        lineWidth: 2 + 0.6 * emph,
        alpha: a0,
        glow: emph > 0.02 ? Kit.alpha(accent, (0.45 + 0.15 * breathe) * emph) : null,
        glowBlur: 16
      });
      pen.text(title, x + 18, top + 25, { size: 15, weight: 800, tracking: 1.2, color: Kit.mix(C.muted, accent, emph), alpha: 0.95 * a0 });
      pen.text(hint, x + w - 18, top + 25, { size: 14, weight: 600, color: C.muted, align: 'right', alpha: 0.68 * a0 });
      return { x: x + 16, w: w - 32 };
    }

    function fileRow(rx, top, rowW, name, tone, status, o = {}) {
      const color = tone === 'conflict' ? C.b : tone === 'modified' ? C.c : tone === 'staged' ? C.a : C.line;
      const a = (o.alpha == null ? 1 : o.alpha) * a0;
      if (a <= 0.001) return;
      const fillMix = tone === 'clean' ? 0.03 : tone === 'conflict' ? 0.14 : 0.13;
      const sc = o.scale == null ? 1 : o.scale;
      const ctx = pen.ctx;
      const cx = rx + rowW / 2, cy = top + ROW_H / 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(sc, sc);
      ctx.translate(-cx, -cy);
      pen.card(rx, top, rowW, ROW_H, {
        r: 10, fill: Kit.mix(C.paper, tone === 'clean' ? C.ink : color, fillMix),
        stroke: Kit.alpha(Kit.mix(C.line, color, tone === 'clean' ? 0 : 0.75), 0.9),
        lineWidth: tone === 'clean' ? 1.5 : 2,
        alpha: a,
        shadow: o.shadow ? 14 : null,
        glow: o.glow && o.glowAlpha > 0.01 ? Kit.alpha(o.glow, o.glowAlpha) : null,
        glowBlur: o.glowBlur || 14
      });
      pen.circle(rx + 18, top + ROW_H / 2, 4.5, { fill: Kit.mix(C.line, color, tone === 'clean' ? 0.1 : 1), alpha: a });
      pen.text(name, rx + 32, top + ROW_H / 2 + 1, {
        size: 17, weight: 600, mono: true,
        color: Kit.mix(C.muted, C.ink, tone === 'clean' ? 0.55 : 1), alpha: a
      });
      pen.text(status, rx + rowW - 14, top + ROW_H / 2 + 1, {
        size: 14, weight: 700, align: 'right',
        color: tone === 'clean' ? C.muted : color,
        alpha: a * (o.statusAlpha == null ? 1 : o.statusAlpha)
      });
      ctx.restore();
    }

    const work = stageBox(WORK.y, WORK.h, 'WORKING FOLDER', 'your edits', conflict ? C.b : C.a, emphWork);
    s.files.forEach((f, i) => {
      const top = WORK.y + 48 + i * 44;
      const tone = f.status === 'conflict' ? 'conflict' : f.status === 'modified' ? 'modified' : 'clean';
      const status = tone === 'conflict' ? 'conflict' : tone === 'modified' ? 'modified' : 'unchanged';
      let scale = 1, glow = null, glowA = 0, statusA = 1, alpha = 1;
      if (intro) alpha = Kit.stagger(motion, i, { duration: 0.34, delay: 0.28, gap: 0.06 });
      if (last.kind === 'edit' && f.name === last.file) {
        const p = Kit.anim(motion, 0.5, 0.05, 'back');
        scale = 0.94 + 0.06 * p;
        glow = C.c; glowA = Math.sin(Math.PI * Kit.clamp(p)) * 0.9;
      }
      if (tone === 'conflict') {
        glow = C.b; glowA = 0.4 + 0.45 * breathe; statusA = 0.72 + 0.28 * breathe;
      }
      fileRow(work.x, top, work.w, f.name, tone, status, { scale, glow, glowAlpha: glowA, statusAlpha: statusA, alpha });
    });

    const stage = stageBox(STAGE.y, STAGE.h, 'STAGING AREA', 'next snapshot', C.a, emphStage);
    const arrive = (last.kind === 'stage' || last.kind === 'resolve') ? Kit.anim(motion, 0.34, 0.4, 'back') : 1;
    if (s.staged.length && arrive > 0.02) {
      s.staged.forEach((name, i) => {
        fileRow(stage.x, STAGE.y + 48 + i * 44, stage.w, name, 'staged', 'staged', {
          scale: 0.88 + 0.12 * arrive, alpha: Kit.clamp(arrive * 1.5)
        });
      });
    } else {
      pen.text('(empty)', stage.x + 6, STAGE.y + 66, { size: 16, weight: 500, italic: true, color: C.muted, alpha: 0.62 * a0 });
    }

    const repo = stageBox(REPO.y, REPO.h, 'REPOSITORY', 'saved history', C.a, 0);
    pen.text(`HEAD → ${s.head}`, repo.x + 2, REPO.y + 58, { size: 17, weight: 700, color: C.ink, alpha: a0 });
    pen.text(`${s.head} = ${s.branches[s.head]}`, repo.x + 2, REPO.y + 84, { size: 15, weight: 600, mono: true, color: C.muted, alpha: a0 });
    if (s.merge) {
      const ok = s.merge.resolved;
      pen.text(`${ok ? 'merge ' + s.merge.from + ': resolved' : 'merging ' + s.merge.from + ': conflict'}`,
        repo.x + 2, REPO.y + 108, { size: 16, weight: 700, color: ok ? C.a : C.b, alpha: a0 * (ok ? 1 : 0.78 + 0.22 * breathe) });
    }

    const midX = BOX.x + BOX.w / 2;
    const addActive = (last.kind === 'stage' || last.kind === 'resolve') ? Kit.anim(motion, 0.25, 0) : 0;
    const commitActive = last.kind === 'commit' ? Kit.anim(motion, 0.25, 0) : 0;

    function flowArrow(y0, y1, label, active) {
      const col = Kit.mix(C.muted, C.a, active);
      pen.arrow(midX, y0, midX, y1 - 2, { color: Kit.alpha(col, 0.65 + 0.35 * active), width: 2.5 + 0.7 * active, headSize: 12, alpha: a0 });
      pen.text(label, midX + 16, (y0 + y1) / 2 + 1, { size: 16, weight: 700, color: col, alpha: (0.72 + 0.28 * active) * a0 });
      if (active > 0.02 && !reduce) {
        for (let j = 0; j < 2; j++) {
          const u = Kit.phase(t, 0.55, j * 0.5);
          const yy = Kit.lerp(y0 + 5, y1 - 9, u);
          const ca = Math.sin(Math.PI * u) * active * a0;
          pen.line(midX - 7, yy - 4, midX, yy + 2, { color: C.a, width: 3, alpha: ca });
          pen.line(midX, yy + 2, midX + 7, yy - 4, { color: C.a, width: 3, alpha: ca });
        }
      }
    }
    flowArrow(WORK.y + WORK.h + 4, STAGE.y - 6, 'git add', addActive);
    flowArrow(STAGE.y + STAGE.h + 4, REPO.y - 6, 'git commit', commitActive);
  }

  function paintFlights(pen, s, motion, C, last, a0) {
    if (!motion) return;

    function chip(label, x, y, scale, alpha) {
      const w = pen.measure(label, { size: 17, weight: 600, mono: true }) + 62;
      const ctx = pen.ctx;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      pen.card(-w / 2, -ROW_H / 2, w, ROW_H, {
        r: 10, fill: Kit.mix(C.paper, C.a, 0.16), stroke: C.a, lineWidth: 2.2,
        alpha, glow: Kit.alpha(C.a, 0.7), glowBlur: 18, shadow: 14
      });
      pen.circle(-w / 2 + 18, 0, 4.5, { fill: C.a, alpha });
      pen.text(label, -w / 2 + 32, 1, { size: 17, weight: 600, mono: true, color: C.ink, alpha });
      ctx.restore();
    }

    const rowCx = BOX.x + 16 + (BOX.w - 32) / 2;

    if (last.kind === 'stage' || last.kind === 'resolve') {
      const p = Kit.anim(motion, 0.46, 0, 'inOut');
      if (p > 0.002 && p < 0.999) {
        const row = Math.max(0, s.files.findIndex(f => f.name === last.file));
        const fromY = WORK.y + 48 + row * 44 + ROW_H / 2;
        const toY = STAGE.y + 48 + ROW_H / 2;
        const x = rowCx + 30 * Math.sin(Math.PI * p);
        const y = Kit.lerp(fromY, toY, p);
        chip(last.file, x, y, 0.94 + 0.1 * Math.sin(Math.PI * p), a0);
      }
    }

    if (last.kind === 'commit') {
      const p = Kit.anim(motion, 0.46, 0, 'inOut');
      if (p > 0.002 && p < 0.999) {
        const c = findCommit(s, last.h);
        if (!c) return;
        const label = last.files.length ? (last.files.length === 1 ? last.files[0] : last.files.length + ' files') : 'snapshot';
        const from = { x: rowCx, y: STAGE.y + 48 + ROW_H / 2 };
        const to = { x: gx(s.commits.indexOf(c), s.commits.length), y: laneY(c.lane) };
        const p1 = { x: from.x - 40, y: from.y - 150 };
        const p2 = { x: to.x + 150, y: to.y - 150 };
        const pt = cubic(from, p1, p2, to, p);
        chip(label, pt.x, pt.y, 0.86 + 0.16 * Math.sin(Math.PI * p), a0 * (1 - Kit.clamp((p - 0.82) / 0.18)));
      }
    }
  }

  function paint(pen, s, motion) {
    const C = {
      paper: pen.c('paper'), ink: pen.c('ink'), line: pen.c('line'),
      muted: pen.c('muted'), a: pen.c('a'), b: pen.c('b'), c: pen.c('c')
    };
    const t = motion ? motion.t : 99;
    const reduce = !!(motion && motion.reducedMotion);
    const last = s.lastAction || { kind: 'init' };
    const focus = focusOf(last);
    const focusIn = Kit.anim(motion, 0.4, 0.04);
    const histFocus = focus === 'history' ? focusIn : 0;
    const chgFocus = (focus === 'working' || focus === 'staging') ? focusIn : 0;
    const histDim = 1 - 0.16 * chgFocus;
    const chgDim = 1 - 0.16 * histFocus;
    const breathe = reduce ? 0.5 : Kit.breathe(t, 2.6);

    pen.dotGrid(0, 0, pen.W, pen.H, { gap: 28, r: 1.15, color: C.line, alpha: 0.42 });

    function panel(rect, title, hint, emphasis) {
      pen.card(rect.x, rect.y, rect.w, rect.h, {
        r: 22,
        fill: Kit.mix(C.paper, C.ink, 0.03),
        stroke: Kit.mix(C.line, C.a, emphasis),
        lineWidth: 2 + 0.8 * emphasis,
        shadow: 26,
        glow: emphasis > 0.02 ? Kit.alpha(C.a, 0.8 * emphasis) : null,
        glowBlur: 18 + 8 * breathe
      });
      pen.text(title, rect.x + 28, rect.y + 34, {
        size: 15, weight: 800, tracking: 2,
        color: Kit.mix(C.muted, C.a, emphasis * 0.8), alpha: 0.95
      });
      pen.text(hint, rect.x + rect.w - 28, rect.y + 34, { size: 14, weight: 600, color: C.muted, align: 'right', alpha: 0.7 });
    }

    panel({ x: HIST.x, y: CARD.y, w: HIST.w, h: CARD.h }, 'HISTORY', 'time flows →', histFocus);
    panel({ x: CHG.x, y: CARD.y, w: CHG.w, h: CARD.h }, 'CHANGES', 'local → saved', chgFocus);

    paintHistory(pen, s, motion, C, last, t, reduce, histDim);
    paintChanges(pen, s, motion, C, last, t, reduce, chgDim);
    paintFlights(pen, s, motion, C, last, 1);
  }

  function GitStory(config) {
    const story = config.story || [];
    return {
      name: config.name || 'Git story',
      animated: true,

      init() {
        const state = initialState(config);
        return { state, note: state.note };
      },

      step(s) {
        const i = s.n;
        if (i >= story.length) return { state: s, note: s.note, done: true };
        const next = apply(s, story[i]);
        next.n = i + 1;
        return { state: next, note: next.note, done: next.n >= story.length };
      },

      draw(state, ctx, view, params, motion) {
        const pen = Kit.pen(ctx, view, motion);
        try { paint(pen, state, motion); } finally { pen.restore(); }
      },

      readout(s) {
        const cards = [{ label: 'HEAD', value: s.head }];
        if (s.merge) cards.push({ label: 'Merge', value: s.merge.resolved ? 'resolved' : 'conflict' });
        for (const name of Object.keys(s.branches)) cards.push({ label: name, value: s.branches[name] });
        cards.push({ label: 'Staged', value: s.staged.length ? s.staged.join(', ') : '—' });
        return cards;
      },

      math(s) { return s.command || []; }
    };
  }

  return Object.assign(GitStory, { edit, stage, commit, branch, switchTo, merge, resolve, apply, initialState });
});
