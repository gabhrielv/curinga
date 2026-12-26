import type { RunView } from '../../net/protocol'
import fixtures from './fixtures.json'

export const views = fixtures.views as unknown as Record<string, RunView>
export type Story = keyof typeof fixtures.stories

/** A moment of a real run, view by view (backend/scripts/run_view_fixtures.py). */
export function story(name: Story): RunView[] {
  const told: RunView[] = []
  for (const changed of fixtures.stories[name] as unknown as Partial<RunView>[]) told.push({ ...told.at(-1), ...changed } as RunView)
  return told
}
