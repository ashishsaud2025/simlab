Engine.register({
  name: 'K-means clustering',
  params: [{ key: 'k', label: 'Clusters (k)', min: 2, max: 3, step: 1, value: 3 }],

  init(p, rand) {
    const blobs = [[.25, .3], [.7, .35], [.5, .75]];
    const points = Array.from({ length: 60 }, (_, i) => {
      const [x, y] = blobs[i % 3];
      return { x: x + (rand() - .5) * .3, y: y + (rand() - .5) * .3, g: -1 };
    });
    const centers = Array.from({ length: p.k }, () => ({ x: rand(), y: rand() }));
    return { state: { points, centers, phase: 'assign' }, note: 'Random start centers. Press Step.' };
  },

  step(s) {
    const d = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
    if (s.phase === 'assign') {
      let changed = 0;
      const points = s.points.map(pt => {
        let g = 0;
        s.centers.forEach((c, i) => { if (d(pt, c) < d(pt, s.centers[g])) g = i; });
        if (g !== pt.g) changed++;
        return { ...pt, g };
      });
      return {
        state: { ...s, points, phase: 'move' },
        note: changed ? `Nearest-center pass: ${changed} points changed group.`
                      : 'No points changed group. K-means has converged.',
        done: !changed
      };
    }
    const centers = s.centers.map((c, i) => {
      const mine = s.points.filter(pt => pt.g === i);
      if (!mine.length) return c;
      return { x: mine.reduce((a, b) => a + b.x, 0) / mine.length,
               y: mine.reduce((a, b) => a + b.y, 0) / mine.length };
    });
    return { state: { ...s, centers, phase: 'assign' }, note: 'Move each center to the mean of its points.' };
  },

  draw(s, ctx, v) {
    const col = i => v.color(['a', 'b', 'c'][i] || 'line');
    for (const pt of s.points) {
      ctx.fillStyle = col(pt.g);
      ctx.beginPath(); ctx.arc(v.x(pt.x), v.y(pt.y), 4, 0, 7); ctx.fill();
    }
    s.centers.forEach((c, i) => {
      ctx.fillStyle = col(i); ctx.strokeStyle = v.color('ink'); ctx.lineWidth = 2;
      ctx.fillRect(v.x(c.x) - 7, v.y(c.y) - 7, 14, 14);
      ctx.strokeRect(v.x(c.x) - 7, v.y(c.y) - 7, 14, 14);
    });
  }
});
