const Engine = (() => {
  const registered = [];
  const NAME_RE = /^[a-z][a-z0-9-]*$/;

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

  const core = { makeRand, validate, evaluate, initParams, createRun, stepRun, NAME_RE };

  return {
    core,
    registered,
    register(def) { registered.push(def); },
    createPreview: null
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
