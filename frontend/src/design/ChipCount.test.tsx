import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { i18n } from '../i18n'
import { ChipCount } from './ChipCount'

describe('ChipCount', () => {
  afterEach(async () => {
    await i18n.changeLanguage('pt-BR')
  })

  it('gives screen readers only the final value, formatted for the language', () => {
    const { rerender } = render(<ChipCount value={1000} />)
    expect(screen.getByText('1.000', { selector: '.sr-only' })).toBeInTheDocument()
    rerender(<ChipCount value={1250} />)
    expect(screen.getByText('1.250', { selector: '.sr-only' })).toBeInTheDocument()
  })

  it('formats with the active language', async () => {
    await i18n.changeLanguage('en')
    render(<ChipCount value={1000} />)
    expect(screen.getByText('1,000', { selector: '.sr-only' })).toBeInTheDocument()
  })

  it('counts the visible number to the new value', async () => {
    const { container, rerender } = render(<ChipCount value={10} />)
    const visible = container.querySelector('[aria-hidden="true"]')
    expect(visible).toHaveTextContent('10')
    rerender(<ChipCount value={500} />)
    await waitFor(() => expect(visible).toHaveTextContent('500'), { timeout: 3000 })
  })
})
