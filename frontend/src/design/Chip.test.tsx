import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { chipNode } from './chipArt'
import { Chip, ChipSprite, ChipStack } from './Chip'

describe('the Valor chip', () => {
  it('draws each value once in the sprite, engraved, and once lite for small chips', () => {
    const { container } = render(<ChipSprite />)
    const ids = [...container.querySelectorAll('symbol')].map((s) => s.id)
    expect(ids).toEqual(['chip-500', 'chip-500-lite', 'chip-100', 'chip-100-lite', 'chip-25', 'chip-25-lite', 'chip-5', 'chip-5-lite', 'chip-1', 'chip-1-lite'])
    expect(container.querySelector('#chip-100')).toHaveTextContent('100')
    expect(container.querySelector('#chip-100-lite')?.querySelector('text')).toBeNull()
  })

  it('points to its value, lite under 24 px, and turns only its face', () => {
    const { container } = render(<><Chip value={100} size={28} rotation={47} data-chip={3} /><Chip value={5} size={18} /></>)
    const [big, small] = [...container.querySelectorAll('svg')]
    expect(big!.querySelector('use')).toHaveAttribute('href', '#chip-100')
    expect(big).toHaveAttribute('data-chip', '3')
    expect(big!.querySelector('g')).toHaveAttribute('transform', 'rotate(47)')
    expect(big!.querySelectorAll(':scope > circle')).toHaveLength(2) // shadow and rim, unturned
    expect(small!.querySelector('use')).toHaveAttribute('href', '#chip-5-lite')
  })

  it('builds the same chip as a DOM node for the effects outside React', () => {
    const node = chipNode(500, 22, 90)
    expect(node.querySelector('use')).toHaveAttribute('href', '#chip-500-lite')
    expect(node.getAttribute('width')).toBe('22')
    expect(node.querySelector('g')).toHaveAttribute('transform', 'rotate(90)')
  })

  it('stacks 1 to 8 chips beside a balance, the big ones at the bottom', () => {
    const { container } = render(<><ChipStack count={12} /><ChipStack count={0} /></>)
    const [tall, short] = [...container.querySelectorAll('[data-reward="stack"]')]
    const values = [...tall!.querySelectorAll('use')].map((u) => u.getAttribute('href'))
    expect(values).toHaveLength(8)
    expect(values[0]).toBe('#chip-500')
    expect(values.at(-1)).toBe('#chip-5')
    expect(short!.querySelectorAll('svg')).toHaveLength(1)
  })
})
