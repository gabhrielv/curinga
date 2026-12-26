import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'
import { i18n } from '../i18n'

// jsdom reports navigator.language = "en-US". Tests run as a PT-BR browser, the product default,
// so signed-out pages (which follow the browser) speak PT-BR too.
Object.defineProperty(window.navigator, 'language', { value: 'pt-BR', configurable: true })
void i18n.changeLanguage('pt-BR')
// jsdom has no 2D canvas; say so quietly instead of logging "not implemented" (no particles in tests).
HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext
// nor does it decode pictures
HTMLImageElement.prototype.decode ??= () => Promise.resolve()
afterEach(() => cleanup())
