/**
 * Cap a list grouped by concept by taking one item per concept per round, so trimming never drops a whole concept
 * (provided max is at least the number of concepts).
 */
export function trimEvenly<T>(perConcept: T[][], max: number): T[] {
  const kept = perConcept.map(() => 0);
  let left = max;
  for (let round = 0; left > 0 && perConcept.some(q => q.length > round); round++) {
    for (let i = 0; i < perConcept.length && left > 0; i++) {
      if (perConcept[i].length > round) { kept[i]++; left--; }
    }
  }
  return perConcept.flatMap((q, i) => q.slice(0, kept[i]));
}
