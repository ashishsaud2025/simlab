(() => {
  const f = x => 3 * (x - .6) ** 2 + .1;
  const slope = x => 6 * (x - .6);

  Engine.register({
    name: 'Gradient descent',
    animated: true,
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

    draw(s, ctx, v, p, motion) {
      const t = Kit.anim(motion, 0.8, 0, 'inOut');
      const from = motion.prev ? motion.prev.x : s.x;
      const x = Kit.lerp(from, s.x, t);
      const at = u => [v.x(u), v.y(f(u) * .75)];
      const line = (color, width, a, b, steps) => {
        ctx.strokeStyle = v.color(color); ctx.lineWidth = width;
        ctx.beginPath();
        for (let i = 0; i <= steps; i++) ctx.lineTo(...at(a + (b - a) * i / steps));
        ctx.stroke();
      };
      const dot = (u, r, color) => {
        ctx.fillStyle = v.color(color);
        ctx.beginPath(); ctx.arc(...at(u), r, 0, 7); ctx.fill();
      };
      line('line', 2, 0, 1, 100);
      s.trail.forEach((u, i) => {
        ctx.globalAlpha = .25 + .6 * (i + 1) / s.trail.length;
        dot(u, 4, 'a');
      });
      ctx.globalAlpha = 1;
      const tan = d => [v.x(x + d), v.y((f(x) + slope(x) * d) * .75)];
      ctx.strokeStyle = v.color('c'); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(...tan(-.12)); ctx.lineTo(...tan(.12)); ctx.stroke();
      dot(x, 8, 'b');
    }
  });
})();
