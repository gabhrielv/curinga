import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from './en.json'
import ptBR from './pt-BR.json'

export type Locale = 'pt-BR' | 'en'
export const LOCALES: readonly Locale[] = ['pt-BR', 'en']

export function detectLocale(preferred?: string | null): Locale {
  if (preferred === 'en' || preferred === 'pt-BR') return preferred
  const nav = typeof navigator === 'undefined' ? '' : navigator.language
  return nav.toLowerCase().startsWith('en') ? 'en' : 'pt-BR'
}

export const i18n = i18next.createInstance()
// Screen readers pick the voice from <html lang>, so it follows the UI language.
i18n.on('languageChanged', (lng) => {
  if (typeof document !== 'undefined') document.documentElement.lang = lng
})
void i18n.use(initReactI18next).init({
  resources: { 'pt-BR': { translation: ptBR }, en: { translation: en } },
  lng: detectLocale(),
  fallbackLng: 'pt-BR',
  interpolation: { escapeValue: false },
})
