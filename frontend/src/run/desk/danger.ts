/** Danger is in the ink: from 45% to 90% of the limit it goes from black to red, and from half of it
 * the paper browns from its edges. The limit is always written beside the sum. */
export function dangerOf(debt: number, limit: number): { '--debt': string; '--worry': number } {
  const full = limit > 0 ? debt / limit : 1
  const red = Math.min(1, Math.max(0, (full - 0.45) / 0.45))
  return {
    '--debt': `color-mix(in srgb, var(--blood) ${Math.round(red * 100)}%, var(--color-ink))`,
    '--worry': Math.min(1, Math.max(0, (full - 0.5) / 0.5)),
  }
}
