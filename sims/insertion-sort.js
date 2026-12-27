Engine.register(Trace.array({
  name: 'Insertion sort',
  actions: { take: 'Take the next item', shift: 'Move it left' },
  build(p, rand, rec) {
    const items = Array.from({ length: 8 }, (_, id) => ({ id, v: 1 + Math.floor(rand() * 99) }));
    rec({ items, hi: [] }, 'Unsorted array.');
    for (let i = 1; i < items.length; i++) {
      rec({ items, hi: [i] }, `Take ${items[i].v}.`, 'take'); // @take
      for (let j = i; j > 0 && items[j - 1].v > items[j].v; j--) {
        [items[j - 1], items[j]] = [items[j], items[j - 1]];
        rec({ items, hi: [j - 1] }, `Move ${items[j - 1].v} left.`, 'shift'); // @shift
      }
    }
    rec({ items, hi: [] }, 'Sorted.');
  }
}));
