/**
 * Levenshtein distance utility for rename detection.
 * Uses O(min(m,n)) space optimization with two-row DP.
 */
export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;

  if (m === 0) return n;
  if (n === 0) return m;

  // Use shorter string as the inner loop for space optimization
  if (m < n) return levenshtein(b, a);

  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let curr = new Array<number>(n + 1);

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }

  return prev[n];
}

/**
 * Checks if two schema objects have the same nested structure (keys match recursively).
 */
export function hasSameStructure(
  a: Record<string, unknown> | undefined,
  b: Record<string, unknown> | undefined,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;

  const aProps = (a as Record<string, unknown>).properties as
    | Record<string, unknown>
    | undefined;
  const bProps = (b as Record<string, unknown>).properties as
    | Record<string, unknown>
    | undefined;

  if (!aProps && !bProps) return true;
  if (!aProps || !bProps) return false;

  const aKeys = Object.keys(aProps).sort();
  const bKeys = Object.keys(bProps).sort();

  if (aKeys.length !== bKeys.length) return false;
  if (!aKeys.every((key, i) => key === bKeys[i])) return false;

  // Deep structural comparison: recurse into matching keys
  for (const key of aKeys) {
    const aChild = aProps[key] as Record<string, unknown> | undefined;
    const bChild = bProps[key] as Record<string, unknown> | undefined;

    // Check type match
    if (aChild?.type !== bChild?.type) return false;

    // Recursively check nested objects
    if (aChild?.type === 'object' && bChild?.type === 'object') {
      if (!hasSameStructure(aChild, bChild)) return false;
    }

    // Check array items structure
    if (aChild?.type === 'array' && bChild?.type === 'array') {
      const aItems = aChild.items as Record<string, unknown> | undefined;
      const bItems = bChild.items as Record<string, unknown> | undefined;
      if (aItems && bItems && !hasSameStructure(aItems, bItems)) return false;
    }
  }

  return true;
}
