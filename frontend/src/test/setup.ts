import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'
import { i18n } from '../i18n'

// jsdom reports navigator.language = "en-US"; the product default is PT-BR.
void i18n.changeLanguage('pt-BR')
afterEach(() => cleanup())
