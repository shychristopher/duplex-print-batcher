export function recommendedSheets(pageCount) {
  const targetPairs = 10;
  const increment = 5;
  const sheets = Math.ceil(pageCount / (2 * targetPairs * increment)) * increment;
  return Math.max(10, Math.min(100, sheets));
}

export function planBatches(pageCount, sheets, reverse = false, skipped = []) {
  if (!Number.isInteger(pageCount) || pageCount < 1 || !Number.isInteger(sheets) || sheets < 1) {
    throw new RangeError('Enter a positive whole number of sheets and use a document with at least one page.');
  }

  const excluded = new Set(skipped);
  const remaining = [];
  for (let index = 0; index < pageCount; index++) {
    if (!excluded.has(index)) remaining.push(index);
  }
  const batches = [];
  for (let start = 0; start < remaining.length; start += sheets * 2) {
    const end = Math.min(start + sheets * 2, remaining.length);
    const odd = [];
    const even = [];
    for (let index = start; index < end; index += 2) {
      odd.push(remaining[index]);
      even.push(index + 1 < end ? remaining[index + 1] : null);
    }
    if (reverse) even.reverse();
    batches.push({ start: remaining[start] + 1, end: remaining[end - 1] + 1, odd, even });
  }
  return batches;
}

export function listPasses(batches) {
  return batches.flatMap(batch => [
    { side: 'odd', pages: batch.odd },
    { side: 'even', pages: batch.even },
  ]);
}
