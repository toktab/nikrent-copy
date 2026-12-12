/**
 * What each დგარი kit is made of (the user, 2026-12-12). A kit is one object
 * on the plan - dragged as one, drawn as one - but every list counts what is
 * in it, exactly as if those parts had been put down one by one: the bill of
 * materials, the PDF, ნახაზის ინფორმაცია, stock.
 */
export const POST_KIT_PARTS: Readonly<Record<string, ReadonlyArray<readonly [materialId: string, count: number]>>> = {
  'post-kit-full': [
    ['post-100', 1],
    ['post-200', 1],
    ['post-head', 2],
    ['post-base', 1],
  ],
  'post-kit-200': [
    ['post-200', 1],
    ['post-head', 1],
    ['post-base', 1],
  ],
  'post-kit-100': [
    ['post-100', 1],
    ['post-head', 1],
    ['post-base', 1],
  ],
};

/**
 * Add `n` of a material to a count, a kit as its parts. A kit whose parts are
 * not all in the catalog is counted as itself - nothing is lost silently.
 */
export function addCounted(
  counts: Map<string, number>,
  materialId: string,
  n: number,
  has: (id: string) => boolean = () => true,
): void {
  const parts = POST_KIT_PARTS[materialId];
  if (parts && parts.every(([id]) => has(id))) {
    for (const [id, each] of parts) counts.set(id, (counts.get(id) ?? 0) + each * n);
    return;
  }
  counts.set(materialId, (counts.get(materialId) ?? 0) + n);
}
