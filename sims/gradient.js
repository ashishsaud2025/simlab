(() => {
  const f = x => 3 * (x - .6) ** 2 + .1;
  const slope = x => 6 * (x - .6);

  Engine.register({
    name: 'Gradient descent',
    params: [{ key: 'rate', label: 'Learning rate', min: 0.02, max: 0.36, step: 0.02, value: 0.08 }],

    init() {
      return { state: { x: .08, trail: [] }, note: 'Start at x = 0.08. Press Step.' };
    },

    step(s, p) {
      const g = slope(s.x), x = s.x - p.rate * g;
      const out = x < 0 || x > 1;
      return {
        state: { x, trail: [...s.trail, s.x] },
        note: `new x = ${s.x.toFixed(3)} - ${p.rate} × (${g.toFixed(3)}) = ${x.toFixed(3)}` +
              (out ? '. It left the graph; lower the learning rate.' : ''),
        done: out || Math.abs(slope(x)) < .01
      };
    },

    draw(s, ctx, v) {
      ctx.strokeStyle = v.color('line'); ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i <= 100; i++) ctx.lineTo(v.x(i / 100), v.y(f(i / 100) * .75));
      ctx.stroke();
      [...s.trail, s.x].forEach((x, i, all) => {
        ctx.fillStyle = v.color(i === all.length - 1 ? 'b' : 'a');
        ctx.beginPath(); ctx.arc(v.x(x), v.y(f(x) * .75), 5, 0, 7); ctx.fill();
      });
    }
  });
})();
