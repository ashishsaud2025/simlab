Engine.register(Trace.array({
  name: 'Bubble sort',
  actions: { compare: 'Compare a pair', swap: 'Swap them' },
  build(p, rand, rec) {
    const items = Array.from({ length: 8 }, (_, id) => ({ id, v: 1 + Math.floor(rand() * 99) }));
    rec({ items, hi: [] }, 'Unsorted array.');
    for (let end = items.length - 1; end > 0; end--) {
      for (let i = 0; i < end; i++) {
        const [a, b] = [items[i].v, items[i + 1].v];
        rec({ items, hi: [i, i + 1] }, `Compare ${a} and ${b}.`, 'compare'); // @compare
        if (a > b) {
          [items[i], items[i + 1]] = [items[i + 1], items[i]];
          rec({ items, hi: [i, i + 1] }, `${a} > ${b}, so swap.`, 'swap'); // @swap
        }
      }
    }
    rec({ items, hi: [] }, 'Sorted.');
  }
}));
