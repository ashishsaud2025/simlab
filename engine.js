const Engine = (() => {
  const sims = [], $ = id => document.getElementById(id);
  let sim, p, rand, history, at, timer, seed = 1;

  const makeRand = s => () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  function render() {
    const c = $('view'), ratio = devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    c.width = w * ratio; c.height = h * ratio;
    const ctx = c.getContext('2d');
    ctx.scale(ratio, ratio);
    const css = getComputedStyle(document.documentElement);
    const color = n => css.getPropertyValue('--' + n).trim();
    sim.draw(history[at].state, ctx, {
      w, h, color,
      x: v => 20 + v * (w - 40),
      y: v => h - 20 - v * (h - 40)
    }, p);
    $('note').textContent = history[at].note;
    $('count').textContent = 'Step ' + at;
  }

  function pause() { clearInterval(timer); timer = null; $('play').textContent = 'Play'; }

  function next() {
    if (at === history.length - 1) {
      if (history[at].done) return pause();
      history.push(sim.step(history[at].state, p, rand));
    }
    at++;
    render();
  }

  function reset() {
    pause();
    rand = makeRand(seed);
    history = [sim.init(p, rand)];
    at = 0;
    render();
  }

  function load(s) {
    sim = s;
    p = {};
    $('params').replaceChildren();
    for (const d of s.params) {
      p[d.key] = d.value;
      const label = document.createElement('label');
      const input = Object.assign(document.createElement('input'),
        { type: 'range', min: d.min, max: d.max, step: d.step, value: d.value });
      const out = document.createElement('output');
      out.textContent = d.value;
      input.oninput = () => { p[d.key] = +input.value; out.textContent = input.value; reset(); };
      label.append(d.label + ' ', input, ' ', out);
      $('params').append(label);
    }
    reset();
  }

  return {
    register: s => sims.push(s),
    start() {
      sims.forEach((s, i) => $('pick').add(new Option(s.name, i)));
      $('pick').onchange = e => load(sims[e.target.value]);
      $('next').onclick = () => { pause(); next(); };
      $('back').onclick = () => { pause(); if (at > 0) { at--; render(); } };
      $('play').onclick = () => {
        if (timer) return pause();
        timer = setInterval(next, 700);
        $('play').textContent = 'Pause';
      };
      $('reset').onclick = reset;
      $('seed').onclick = () => { seed++; reset(); };
      addEventListener('resize', render);
      load(sims[0]);
    }
  };
})();
