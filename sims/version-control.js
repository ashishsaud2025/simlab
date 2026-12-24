(() => {
  const MAIN = 'main';
  const FEAT = 'feature/validation';
  const MAIN_Y = 0.64;
  const FEAT_Y = 0.30;
  const SANS = '"Trebuchet MS", Verdana, sans-serif';
  const MONO = '"Cascadia Mono", Consolas, "Courier New", monospace';

  const H = { c1: 'a1e4', c2: '7c02', c3: '4d9b', c4: 'e35f', c5: '92b8', c6: '5fa1' };

  const clone = s => ({
    ...s,
    commits: s.commits.map(c => ({ ...c, parents: [...c.parents] })),
    branches: { ...s.branches },
    working: s.working.map(f => ({ ...f })),
    staged: [...s.staged],
    merge: s.merge ? { ...s.merge } : null,
    command: [...s.command]
  });

  function addCommit(s, id, msg, parents, x, lane) {
    s.commits.push({ id, msg, parents, x, y: lane === MAIN ? MAIN_Y : FEAT_Y, lane });
    s.branches[s.head] = id;
    for (const f of s.working) f.status = 'clean';
    s.staged = [];
    s.merge = null;
    s.focus = 'repo';
  }

  function editAndStage(s, edit, note) {
    s.working.find(f => f.name === 'app.js').status = 'modified';
    s.staged = ['app.js'];
    s.focus = 'staging';
    s.command = [`edit app.js   (${edit})`, '$ git add app.js', 'staging ← app.js (the version for the next snapshot)'];
    s.note = note;
  }

  const STEPS = [
    s => editAndStage(s, 'add the signup form',
      'Edited app.js and staged it. The staged version goes into the next commit.'),

    s => {
      addCommit(s, H.c2, 'Add signup form', [H.c1], 0.23, MAIN);
      s.command = ['$ git commit -m "Add signup form"', `new snapshot ${H.c2}   parent: ${H.c1}   →   main moves to ${H.c2}`];
      s.note = 'New snapshot 7c02. main now points to it.';
    },

    s => {
      s.branches[FEAT] = H.c2;
      s.head = FEAT;
      s.focus = 'repo';
      s.command = ['$ git switch -c feature/validation', `new branch feature/validation → ${H.c2}`, 'HEAD → feature/validation'];
      s.note = 'Switched to new branch feature/validation at 7c02.';
    },

    s => editAndStage(s, 'validate the email field',
      'Edited app.js on feature/validation and staged it.'),

    s => {
      addCommit(s, H.c3, 'Validate email', [H.c2], 0.38, FEAT);
      s.command = ['$ git commit -m "Validate email"', `new snapshot ${H.c3}   parent: ${H.c2}   →   feature/validation moves to ${H.c3}`];
      s.note = 'New snapshot 4d9b on feature/validation. main is still at 7c02.';
    },

    s => editAndStage(s, 'require 8-character passwords',
      'Edited app.js again on feature/validation and staged it.'),

    s => {
      addCommit(s, H.c4, 'Require 8-char passwords', [H.c3], 0.53, FEAT);
      s.command = ['$ git commit -m "Require 8-char passwords"', `new snapshot ${H.c4}   parent: ${H.c3}   →   feature/validation moves to ${H.c4}`];
      s.note = 'feature/validation is now at e35f. Next, switch to main for a small fix.';
    },

    s => {
      s.head = MAIN;
      s.focus = 'repo';
      s.command = ['$ git switch main', 'HEAD → main'];
      s.note = 'Switched to main at 7c02.';
    },

    s => editAndStage(s, 'fix the signup heading typo',
      'Edited app.js on main and staged it.'),

    s => {
      addCommit(s, H.c5, 'Fix signup heading typo', [H.c2], 0.70, MAIN);
      s.command = ['$ git commit -m "Fix signup heading typo"', `new snapshot ${H.c5}   parent: ${H.c2}   →   main moves to ${H.c5}`];
      s.note = 'New snapshot 92b8 on main. The branches diverged from 7c02.';
    },

    s => {
      s.head = FEAT;
      s.focus = 'repo';
      s.command = ['$ git switch feature/validation', 'HEAD → feature/validation'];
      s.note = 'Switched to feature/validation at e35f. Merge main to bring in the fix.';
    },

    s => {
      s.merge = { from: MAIN, into: FEAT, base: H.c2, ours: H.c4, theirs: H.c5, conflict: 'app.js', resolved: false };
      s.working.find(f => f.name === 'app.js').status = 'conflict';
      s.staged = [];
      s.focus = 'conflict';
      s.command = ['$ git merge main', `base ${H.c2}   ours ${H.c4} (feature/validation)   theirs ${H.c5} (main)`, 'both sides changed app.js   →   CONFLICT (content): Merge conflict in app.js'];
      s.note = 'Both branches changed app.js since 7c02. Merge paused; resolve app.js and stage it.';
    },

    s => {
      s.merge.resolved = true;
      s.working.find(f => f.name === 'app.js').status = 'clean';
      s.staged = ['app.js'];
      s.focus = 'staging';
      s.command = ['edit app.js   (keep both changes, delete the <<<<<<< ======= >>>>>>> markers)', '$ git add app.js', 'conflict resolved: staging ← app.js'];
      s.note = 'Kept both changes in app.js and staged it. Commit to finish the merge.';
    },

    s => {
      addCommit(s, H.c6, "Merge branch 'main' into feature/validation", [H.c4, H.c5], 0.86, FEAT);
      s.command = ['$ git commit', `merge commit ${H.c6}   parents: [${H.c4}, ${H.c5}]   →   feature/validation moves to ${H.c6}`, '(git had already written the merge message)'];
      s.note = "Merge commit 5fa1 has two parents: e35f and 92b8.";
    },

    s => {
      s.head = MAIN;
      s.focus = 'repo';
      s.command = ['$ git switch main', 'HEAD → main'];
      s.note = 'Switched to main at 92b8. Merge feature/validation to bring it in.';
    },

    s => {
      s.branches[MAIN] = H.c6;
      s.focus = 'repo';
      s.command = ['$ git merge feature/validation', `main is behind ${H.c6}, not diverged   →   fast-forward: main moves to ${H.c6}`, 'no new commit needed'];
      s.note = 'Fast-forward: main moved from 92b8 to 5fa1. Both branches now point to 5fa1.';
    }
  ];

  function init() {
    const state = {
      n: 0,
      commits: [{ id: H.c1, msg: 'Initial commit', parents: [], x: 0.08, y: MAIN_Y, lane: MAIN }],
      branches: { [MAIN]: H.c1 },
      head: MAIN,
      working: [{ name: 'README.md', status: 'clean' }, { name: 'app.js', status: 'clean' }],
      staged: [],
      merge: null,
      focus: 'repo',
      command: ['$ git log --oneline', `${H.c1}  Initial commit   (HEAD → main)`],
      note: 'Start with one snapshot on main. HEAD marks the branch you are on. Press Step.'
    };
    return { state, note: state.note };
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawPill(ctx, v, text, nodeX, nodeY, above, color) {
    ctx.font = `600 12px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 20;
    const h = 22;
    const cx = Math.min(Math.max(nodeX, w / 2 + 4), v.w - w / 2 - 4);
    const cy = above ? nodeY - 38 : nodeY + 38;

    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, above ? cy + h / 2 : cy - h / 2);
    ctx.lineTo(nodeX, above ? nodeY - 16 : nodeY + 16);
    ctx.stroke();

    roundRect(ctx, cx - w / 2, cy - h / 2, w, h, h / 2);
    ctx.fillStyle = v.color('paper');
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = v.color('ink');
    ctx.fillText(text, cx, cy + 0.5);
  }

  function drawBox(ctx, x, y, w, h, title, border, lines, colors) {
    roundRect(ctx, x, y, w, h, 8);
    ctx.fillStyle = colors.paper;
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `700 10.5px ${SANS}`;
    ctx.fillStyle = colors.muted;
    ctx.fillText(title, x + 12, y + 7);
    ctx.font = `12px ${MONO}`;
    lines.forEach((ln, i) => {
      ctx.fillStyle = ln.color || colors.ink;
      ctx.fillText(ln.text, x + 12, y + 21 + i * 14);
    });
  }

  function downArrow(ctx, x, yFrom, yTo, label, color) {
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, yFrom);
    ctx.lineTo(x, yTo - 7);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 4.5, yTo - 8);
    ctx.lineTo(x + 4.5, yTo - 8);
    ctx.lineTo(x, yTo);
    ctx.closePath();
    ctx.fill();

    ctx.font = `10.5px ${SANS}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + 10, (yFrom + yTo) / 2);
  }

  Engine.register({
    name: 'Version control: branches and merges',

    init,

    step(s) {
      const i = s.n;
      if (i >= STEPS.length) return { state: s, note: s.note, done: true };
      const next = clone(s);
      STEPS[i](next);
      next.n = i + 1;
      return { state: next, note: next.note, done: next.n === STEPS.length };
    },

    draw(s, ctx, v) {
      const laneColor = lane => v.color(lane === MAIN ? 'a' : 'b');
      const find = id => s.commits.find(c => c.id === id);

      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      for (const c of s.commits) {
        const x2 = v.x(c.x), y2 = v.y(c.y);
        c.parents.forEach((pid, i) => {
          const p = find(pid);
          const x1 = v.x(p.x), y1 = v.y(p.y);
          const mid = (x1 + x2) / 2;
          ctx.strokeStyle = c.parents.length > 1 && i > 0 ? v.color('c') : laneColor(c.lane);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.bezierCurveTo(mid, y1, mid, y2, x2, y2);
          ctx.stroke();
        });
      }

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const c of s.commits) {
        const x = v.x(c.x), y = v.y(c.y);
        ctx.beginPath();
        ctx.arc(x, y, 15, 0, Math.PI * 2);
        ctx.fillStyle = v.color('paper');
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = c.parents.length > 1 ? v.color('c') : laneColor(c.lane);
        ctx.stroke();
        ctx.font = `600 10px ${MONO}`;
        ctx.fillStyle = v.color('ink');
        ctx.fillText(c.id, x, y + 0.5);
      }

      for (const name of Object.keys(s.branches)) {
        const c = find(s.branches[name]);
        const above = name === MAIN;
        const text = (name === s.head ? 'HEAD → ' : '') + name;
        drawPill(ctx, v, text, v.x(c.x), v.y(c.y), above, laneColor(name === MAIN ? MAIN : FEAT));
      }
    },

    drawSide(s, ctx, v) {
      const active = v.color('a'), idle = v.color('line');
      const colors = { paper: v.color('paper'), ink: v.color('ink'), muted: v.color('muted') };
      const workingLines = s.working.map(f => f.status === 'clean'
        ? { text: f.name, color: v.color('muted') }
        : { text: `${f.name}  ·  ${f.status}`, color: v.color(f.status === 'conflict' ? 'b' : 'c') });
      const stagingLines = s.staged.length
        ? s.staged.map(name => ({ text: name, color: v.color('a') }))
        : [{ text: '(empty)', color: v.color('muted') }];
      const repoLines = [
        { text: `HEAD → ${s.head}`, color: v.color('ink') },
        { text: `${s.head} = ${s.branches[s.head]}`, color: v.color('muted') }
      ];
      if (s.merge) {
        repoLines.push(s.merge.resolved
          ? { text: `merge ${s.merge.from}: resolved`, color: v.color('a') }
          : { text: `merging ${s.merge.from}: conflict`, color: v.color('b') });
      }

      const DESIGN_H = 236;
      const scale = Math.min(1, v.h / DESIGN_H);
      ctx.save();
      ctx.translate(0, Math.max(0, (v.h - DESIGN_H * scale) / 2));
      ctx.scale(scale, scale);
      const W = v.w / scale;
      const left = 18, right = W - 18, mid = W / 2;

      drawBox(ctx, left, 10, right - left, 52, 'WORKING FOLDER',
        s.focus === 'conflict' ? v.color('b') : s.focus === 'working' ? active : idle, workingLines, colors);
      downArrow(ctx, mid, 62, 88, 'git add', s.focus === 'staging' ? active : idle);
      drawBox(ctx, left, 88, right - left, 46, 'STAGING AREA · next snapshot',
        s.focus === 'staging' ? active : idle, stagingLines, colors);
      downArrow(ctx, mid, 134, 160, 'git commit', s.focus === 'repo' ? active : idle);
      drawBox(ctx, left, 160, right - left, 64, 'REPOSITORY',
        s.focus === 'repo' ? active : idle, repoLines, colors);
      ctx.restore();
    },

    readout(s) {
      const cards = [{ label: 'HEAD', value: s.head }];
      if (s.merge) cards.push({ label: 'Merge', value: s.merge.resolved ? 'resolved' : 'conflict' });
      for (const name of [MAIN, FEAT]) {
        if (s.branches[name]) cards.push({ label: name, value: s.branches[name] });
      }
      cards.push({ label: 'Staged', value: s.staged.length ? s.staged.join(', ') : '—' });
      return cards;
    },

    math(s) {
      return s.command;
    }
  });
})();
