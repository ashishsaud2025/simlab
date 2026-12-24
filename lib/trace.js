const Trace = (() => {
  function make(def, draw) {
    const at = (frames, i) => ({ state: { frames, i }, note: frames[i].note, mark: frames[i].mark, done: i === frames.length - 1 });
    return {
      name: def.name, params: def.params, animated: true,
      init(p, rand) {
        const frames = [];
        def.build(p, rand, (data, note, mark) => frames.push({ data: JSON.parse(JSON.stringify(data)), note, mark }));
        return at(frames, 0);
      },
      step: s => at(s.frames, s.i + 1),
      quiz(s) {
        const actions = def.actions || {}, next = s.frames[s.i + 1];
        const keys = Object.keys(actions);
        if (!next || !actions[next.mark] || keys.length < 2) return null;
        return { question: 'What happens next?', options: keys.map(k => actions[k]), answer: keys.indexOf(next.mark) };
      },
      draw(s, ctx, view, p, motion) {
        const k = Kit.pen(ctx, view, motion);
        const prev = motion.prev ? motion.prev.frames[motion.prev.i].data : null;
        draw(k, s.frames[s.i].data, prev, Kit.anim(motion, 0.6, 0, 'inOut'), def);
        k.restore();
      }
    };
  }

  const array = def => make(def, (k, d, prev, t) => {
    const step = 900 / d.items.length, top = Math.max(...d.items.map(x => x.v));
    const was = new Map((prev ? prev.items : []).map((x, i) => [x.id, i]));
    d.items.forEach((item, i) => {
      const x = 50 + step * Kit.lerp(was.has(item.id) ? was.get(item.id) : i, i, t);
      const h = 480 * item.v / top, on = d.hi.includes(i);
      k.card(x + 6, 560 - h, step - 12, h, { r: 8, fill: k.c(on ? 'b' : 'a') });
      k.text(item.v, x + step / 2, 590, { align: 'center', size: 24 });
    });
  });

  const graph = def => make(def, (k, d) => {
    for (const [a, b] of def.edges) k.line(...def.nodes[a], ...def.nodes[b], { color: k.c('line'), width: 4 });
    for (const [id, [x, y]] of Object.entries(def.nodes)) {
      const fill = id === d.current ? 'b' : d.seen.includes(id) ? 'a' : d.waiting.includes(id) ? 'c' : 'paper';
      k.circle(x, y, 36, { fill: k.c(fill), stroke: k.c('ink') });
      k.text(id, x, y, { align: 'center', size: 26, color: k.c(fill === 'paper' ? 'ink' : 'paper') });
    }
  });

  const sequence = def => make(def, (k, d, prev, t) => {
    const x = i => 180 + i * 640 / Math.max(1, def.actors.length - 1);
    def.actors.forEach((name, i) => {
      k.text(name, x(i), 50, { align: 'center', size: 28, weight: 700 });
      k.line(x(i), 85, x(i), 590, { color: k.c('line'), width: 3 });
    });
    d.msgs.forEach((m, i) => {
      const y = 160 + i * 100, last = i === d.msgs.length - 1;
      const color = k.c(last ? 'b' : 'a'), progress = last ? t : 1;
      k.arrow(x(m.from), y, x(m.to), y, { color, width: 4, progress });
      k.text(m.text, (x(m.from) + x(m.to)) / 2, y - 24, { align: 'center', size: 22, alpha: progress });
    });
  });

  return { array, graph, sequence };
})();
