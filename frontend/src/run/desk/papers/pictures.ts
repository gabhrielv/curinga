import type * as art from '../../art'

/** For `vi.mock('../../art', ...)` in tests: there are no pictures to bring. In a file of its own,
 * since what it stands for is what the desk imports. */
export async function withoutPictures(original: () => Promise<unknown>): Promise<typeof art> {
  return { ...(await original() as typeof art), loadArt: async (creditor) => ({ desk: `d-${creditor}`, page: 'p', left: null, cover: 'c', emblem: 'e', pen: 'n' }) }
}
