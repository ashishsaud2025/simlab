const Engine = (() => {
  const registered = [];
  const msg = e => (e && e.message) ? e.message : String(e);

  function makeRand(s) {
    return () => {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function validate(def) {
    if (!def || typeof def !== 'object' || Array.isArray(def)) {
      return 'Call Engine.register({...}) with a sim object.';
    }
    if (typeof def.name !== 'string' || !def.name.trim()) {
      return 'A sim needs a non-empty name.';
    }
    for (const k of ['init', 'step']) {
      if (typeof def[k] !== 'function') return `A sim needs an ${k}(...) function.`;
    }
    for (const k of ['draw', 'drawSide', 'readout', 'math']) {
      if (def[k] != null && typeof def[k] !== 'function') return `${k} must be a function when provided.`;
    }
    if (def.animated != null && typeof def.animated !== 'boolean') return 'animated must be true or false when provided.';
    if (def.params != null) {
      if (!Array.isArray(def.params)) return 'params must be an array of slider definitions.';
      const keys = new Set();
      for (let i = 0; i < def.params.length; i++) {
        const d = def.params[i];
        if (!d || typeof d !== 'object') return `params[${i}] must be an object.`;
        if (typeof d.key !== 'string' || !d.key) return `params[${i}] needs a key.`;
        if (typeof d.label !== 'string' || !d.label) return `Param "${d.key}" needs a label.`;
        for (const f of ['min', 'max', 'step', 'value']) {
          if (typeof d[f] !== 'number' || !Number.isFinite(d[f])) return `Param "${d.key}" needs a numeric ${f}.`;
        }
        if (d.min > d.max) return `Param "${d.key}": min is greater than max.`;
        if (d.step <= 0) return `Param "${d.key}": step must be positive.`;
        if (d.value < d.min || d.value > d.max) return `Param "${d.key}": value must be between min and max.`;
        if (keys.has(d.key)) return `Duplicate param key "${d.key}".`;
        keys.add(d.key);
      }
    }
    return null;
  }

  function evaluate(source) {
    let calls = 0, captured;
    const capture = { register(def) { calls++; captured = def; } };
    try {
      const run = new Function('Engine', String(source) + '\n//# sourceURL=sim.js');
      run(capture);
    } catch (e) {
      return { error: 'Code error: ' + msg(e) };
    }
    if (!calls) return { error: 'No sim found. Call Engine.register({...}) once at the top level.' };
    if (calls > 1) return { error: 'Register one sim per file.' };
    const problem = validate(captured);
    if (problem) return { error: problem };
    return { def: captured };
  }

  function initParams(def, prev) {
    const out = {};
    const old = prev || {};
    for (const d of def.params || []) {
      let v = d.value;
      if (Number.isFinite(old[d.key])) v = Math.min(d.max, Math.max(d.min, old[d.key]));
      out[d.key] = v;
    }
    return out;
  }

  function createRun(def, seed, params) {
    const rand = makeRand(seed);
    const p = params || {};
    try {
      const first = def.init(p, rand);
      if (!first || typeof first !== 'object' || !('state' in first)) {
        return { error: 'init error: init must return { state, note }.' };
      }
      return {
        run: {
          def, seed, rand, at: 0, errored: false,
          params: { ...p },
          history: [{
            state: first.state,
            note: first.note == null ? '' : String(first.note),
            done: !!first.done
          }]
        }
      };
    } catch (e) {
      return { error: 'init error: ' + msg(e) };
    }
  }

  function stepRun(run) {
    const frame = run.history[run.at];
    if (frame.done) return { ok: true, done: true };
    try {
      const out = run.def.step(frame.state, run.params, run.rand);
      if (!out || typeof out !== 'object' || !('state' in out)) {
        throw new Error('step must return { state, note, done }.');
      }
      run.history.push({
        state: out.state,
        note: out.note == null ? '' : String(out.note),
        done: !!out.done
      });
      run.at++;
      return { ok: true };
    } catch (e) {
      run.errored = true;
      return { ok: false, error: 'step error: ' + msg(e) };
    }
  }

  const core = { makeRand, validate, evaluate, initParams, createRun, stepRun };

  function createPreview(els) {
    const doc = els.name.ownerDocument;
    const win = doc.defaultView;
    const PX = 20;

    let def = null, params = {}, seed = 1, run = null;
    let error = '', renderErrors = [], timer = null;
    let shownRun = null, shownState = null, shownPrev = null, frameStart = 0, rafId = null;
    const now = () => (win.performance && win.performance.now ? win.performance.now() : Date.now());
    const still = win.matchMedia ? win.matchMedia('(prefers-reduced-motion: reduce)') : null;

    function pause() {
      if (timer) { win.clearInterval(timer); timer = null; }
      els.play.textContent = 'Play';
    }

    function frame() { return run ? run.history[run.at] : null; }

    function syncMotion() {
      const f = frame();
      if (!f) { shownRun = null; shownState = null; shownPrev = null; return; }
      if (run !== shownRun || f.state !== shownState) {
        shownPrev = run === shownRun ? shownState : null;
        shownRun = run;
        shownState = f.state;
        frameStart = now();
      }
    }

    const speedEl = doc.getElementById && doc.getElementById('speed');
    const speed = () => (speedEl && +speedEl.value) || 1;

    function motionNow() {
      return {
        t: Math.max(0, (now() - frameStart) / 1000 * speed()),
        prev: shownPrev,
        reducedMotion: !!(still && still.matches)
      };
    }

    function showErrors() {
      const text = [error, ...renderErrors].filter(Boolean).join(' · ');
      els.error.textContent = text;
      els.error.hidden = !text;
    }

    function restartRun() {
      run = null;
      if (!def) { error = ''; render(); return; }
      const res = core.createRun(def, seed, params);
      if (res.error) { error = res.error; render(); return; }
      run = res.run;
      error = '';
      render();
    }

    function advance() {
      if (!run || error || run.errored) return;
      const f = frame();
      if (!f || f.done) { pause(); render(); return; }
      const res = core.stepRun(run);
      if (!res.ok) { error = res.error; pause(); }
      const nf = frame();
      if (nf && nf.done && timer) pause();
      render();
    }

    function buildDefUI() {
      els.stage.replaceChildren();
      if (def && typeof def.draw === 'function') {
        const c = doc.createElement('canvas');
        c.className = 'main';
        c.setAttribute('aria-label', 'Main canvas');
        els.stage.append(c);
      }
      if (def && typeof def.drawSide === 'function') {
        const c = doc.createElement('canvas');
        c.className = 'side';
        c.setAttribute('aria-label', 'Side canvas');
        els.stage.append(c);
      }
      els.stage.hidden = !els.stage.childElementCount;

      els.params.replaceChildren();
      const list = (def && def.params) || [];
      for (const d of list) {
        const label = doc.createElement('label');
        label.className = 'param';
        const name = doc.createElement('span');
        name.textContent = d.label;
        const input = doc.createElement('input');
        input.type = 'range';
        input.min = d.min; input.max = d.max; input.step = d.step;
        input.value = params[d.key];
        input.setAttribute('aria-label', d.label);
        const out = doc.createElement('output');
        out.textContent = input.value;
        input.addEventListener('input', () => {
          if (error) return;
          params[d.key] = +input.value;
          out.textContent = input.value;
          pause();
          restartRun();
        });
        label.append(name, input, out);
        els.params.append(label);
      }
      els.params.hidden = !list.length;
    }

    function drawCanvases(f, motion) {
      const css = win.getComputedStyle(doc.documentElement);
      const color = n => css.getPropertyValue('--' + n).trim();
      const ratio = win.devicePixelRatio || 1;
      for (const c of els.stage.querySelectorAll('canvas')) {
        const isMain = c.classList.contains('main');
        const w = c.clientWidth, h = c.clientHeight;
        if (!w || !h) continue;
        const bw = Math.round(w * ratio), bh = Math.round(h * ratio);
        if (c.width !== bw || c.height !== bh) { c.width = bw; c.height = bh; }
        const ctx = c.getContext('2d');
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.save();
        ctx.clearRect(0, 0, w, h);
        const view = {
          w, h, color,
          x: v => PX + v * (w - 2 * PX),
          y: v => h - PX - v * (h - 2 * PX)
        };
        try {
          (isMain ? def.draw : def.drawSide)(f.state, ctx, view, run.params, motion);
        } catch (e) {
          renderErrors.push((isMain ? 'draw' : 'drawSide') + ' error: ' + msg(e));
        } finally {
          ctx.restore();
        }
      }
    }

    function drawReadout(f) {
      els.readout.replaceChildren();
      if (typeof def.readout !== 'function') { els.readout.hidden = true; return; }
      let out;
      try {
        out = def.readout(f.state, run.params);
      } catch (e) {
        renderErrors.push('readout error: ' + msg(e));
        els.readout.hidden = true;
        return;
      }
      if (out == null) { els.readout.hidden = true; return; }
      if (!Array.isArray(out)) {
        renderErrors.push('readout error: readout must return an array of { label, value }.');
        els.readout.hidden = true;
        return;
      }
      for (const item of out) {
        if (!item || typeof item !== 'object') continue;
        const card = doc.createElement('div');
        card.className = 'stat';
        const val = doc.createElement('span');
        val.className = 'stat-value';
        val.textContent = item.value == null ? '—' : String(item.value);
        const key = doc.createElement('span');
        key.className = 'stat-label';
        key.textContent = item.label == null ? '' : String(item.label);
        card.append(val, key);
        els.readout.append(card);
      }
      els.readout.hidden = !els.readout.childElementCount;
    }

    function drawMath(f) {
      els.math.replaceChildren();
      if (typeof def.math !== 'function') { els.math.hidden = true; return; }
      let out;
      try {
        out = def.math(f.state, run.params);
      } catch (e) {
        renderErrors.push('math error: ' + msg(e));
        els.math.hidden = true;
        return;
      }
      const lines = (Array.isArray(out) ? out : [out])
        .filter(x => x != null && String(x).length)
        .map(String);
      if (!lines.length) { els.math.hidden = true; return; }
      for (const line of lines) {
        const div = doc.createElement('div');
        div.className = 'math-line';
        div.textContent = line;
        els.math.append(div);
      }
      els.math.hidden = false;
    }

    function tick() {
      rafId = null;
      const f = frame();
      if (!def || !def.animated || !f || error) return;
      renderErrors = [];
      drawCanvases(f, motionNow());
      showErrors();
      schedule();
    }

    function schedule() {
      if (rafId || !def || !def.animated || error || !frame()) return;
      if (still && still.matches) return;
      rafId = win.requestAnimationFrame(tick);
    }

    function render() {
      renderErrors = [];
      syncMotion();
      const f = frame();

      if (!f) {
        els.stage.hidden = true;
        els.readout.replaceChildren();
        els.readout.hidden = true;
        els.math.replaceChildren();
        els.math.hidden = true;
        els.note.textContent = '';
        els.note.hidden = true;
        els.params.hidden = true;
        els.count.textContent = '';
      } else {
        els.params.hidden = !els.params.childElementCount;
        els.stage.hidden = !els.stage.childElementCount;
        drawCanvases(f, motionNow());
        drawReadout(f);
        drawMath(f);
        els.note.textContent = f.note || '';
        els.note.hidden = !f.note;
        els.count.textContent = 'Step ' + run.at;
      }

      showErrors();

      const frozen = !!error;
      els.back.disabled = !run || frozen || run.at === 0;
      els.next.disabled = !run || frozen || run.errored;
      els.play.disabled = !run || frozen || run.errored || !!(f && f.done);
      els.reset.disabled = !run || frozen;
      els.seed.disabled = !run || frozen;
      for (const input of els.params.querySelectorAll('input')) input.disabled = frozen;
      const want = timer ? 'Pause' : 'Play';
      if (els.play.textContent !== want) els.play.textContent = want;
      schedule();
    }

    els.next.addEventListener('click', () => { pause(); advance(); });
    els.back.addEventListener('click', () => {
      pause();
      if (run && run.at > 0) { run.at--; render(); }
    });
    els.play.addEventListener('click', () => {
      if (timer) { pause(); render(); return; }
      if (!run || error || run.errored) return;
      const f = frame();
      if (!f || f.done) return;
      timer = win.setInterval(advance, (def.animated ? 1100 : 700) / speed());
      render();
    });
    if (speedEl) speedEl.addEventListener('change', () => {
      if (timer) { pause(); els.play.click(); }
    });
    els.reset.addEventListener('click', () => { pause(); restartRun(); });
    els.seed.addEventListener('click', () => { pause(); seed++; restartRun(); });
    win.addEventListener('resize', render);

    return {
      load(newDef) {
        pause();
        def = newDef;
        params = core.initParams(def, params);
        buildDefUI();
        restartRun();
      },
      fail(message) {
        pause();
        error = message;
        render();
      },
      clear(message = '') {
        pause();
        def = null; run = null; params = {}; error = message || '';
        buildDefUI();
        render();
      },
      setName(text) { els.name.textContent = text; },
      pause,
      render
    };
  }

  return {
    core,
    registered,
    register(def) { registered.push(def); },
    createPreview
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
