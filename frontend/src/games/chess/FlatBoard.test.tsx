import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { FlatBoard } from './FlatBoard'
import { SCENARIOS } from './scene/harness'

describe('the flat board', () => {
  // Found in review (18/10/2026): the Fog's stripes covered my own pieces in the other half.
  it("veils the Fog's half but keeps my pieces there in sight", () => {
    render(<FlatBoard view={SCENARIOS.fog_drawn_white_sees.views[4]!} onMove={vi.fn()} />) // exd5 into the Fog
    expect(screen.getByRole('gridcell', { name: 'd5, peão branco' })).not.toHaveClass('fog')
    expect(screen.getByRole('gridcell', { name: 'e7, na Névoa' })).toHaveClass('fog')
    expect(screen.getByRole('gridcell', { name: 'e2, vazia' })).not.toHaveClass('fog')
  })

  it('marks a piece the Ice holds and a piece burning', () => {
    const { unmount } = render(<FlatBoard view={SCENARIOS.ice_holds_and_melts.views[4]!} onMove={vi.fn()} />)
    expect(screen.getByRole('gridcell', { name: /^a4, torre branca/ })).toHaveClass('held')
    unmount()
    render(<FlatBoard view={SCENARIOS.lava_burns.views[5]!} onMove={vi.fn()} />)
    expect(screen.getByRole('gridcell', { name: /^a4, torre branca/ })).toHaveClass('burning')
  })
})
