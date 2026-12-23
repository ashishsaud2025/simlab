Engine.register({
  name: 'Bouncing point',
  params: [
    { key: 'speed', label: 'Speed', min: 0.02, max: 0.2, step: 0.01, value: 0.06 }
  ],

  init(p, rand) {
    return {
      state: { x: rand(), y: rand(), vx: 1, vy: 1, bounces: 0 },
      note: 'A point drifts and bounces off the walls. Press Step.'
    };
  },

  step(s, p) {
    let { x, y, vx, vy, bounces } = s;
    x += vx * p.speed;
    y += vy * p.speed;
    if (x < 0 || x > 1) { vx = -vx; x = clamp01(x); bounces++; }
    if (y < 0 || y > 1) { vy = -vy; y = clamp01(y); bounces++; }
    return {
      state: { x, y, vx, vy, bounces },
      note: `The point is at (${x.toFixed(2)}, ${y.toFixed(2)}). Bounces: ${bounces}.`
    };
  },

  draw(s, ctx, v) {
    ctx.fillStyle = v.color('a');
    ctx.beginPath();
    ctx.arc(v.x(s.x), v.y(s.y), 8, 0, Math.PI * 2);
    ctx.fill();
  },

  readout(s) {
    return [
      { label: 'x', value: s.x.toFixed(2) },
      { label: 'y', value: s.y.toFixed(2) },
      { label: 'Bounces', value: s.bounces }
    ];
  }
});

function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}
