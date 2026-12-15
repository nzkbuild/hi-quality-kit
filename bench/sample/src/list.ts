/** Removes duplicates, keeping the first occurrence of each value in order. */
export function dedupe(items: number[]): number[] {
  const out: number[] = [];
  for (const item of items) {
    if (!out.includes(item)) out.push(item);
  }
  return out;
}
