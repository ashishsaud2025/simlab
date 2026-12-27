Engine.register(Trace.graph({
  name: 'Breadth-first search',
  nodes: { A: [500, 80], B: [300, 250], C: [700, 250], D: [180, 450], E: [420, 450], F: [700, 450] },
  edges: [['A', 'B'], ['A', 'C'], ['B', 'D'], ['B', 'E'], ['C', 'F'], ['E', 'F']],
  build(p, rand, rec) {
    const seen = [], waiting = ['A'];
    rec({ current: null, seen, waiting }, 'Queue: A');
    while (waiting.length) {
      const current = waiting.shift();
      rec({ current, seen, waiting }, `Visit ${current}.`, 'visit'); // @visit
      seen.push(current);
      for (const [a, b] of this.edges) {
        const n = a === current ? b : b === current ? a : null;
        if (n && !seen.includes(n) && !waiting.includes(n)) waiting.push(n);
      }
      rec({ current, seen, waiting }, `Queue: ${waiting.join(', ') || 'empty'}`, 'enqueue'); // @enqueue
    }
  }
}));
