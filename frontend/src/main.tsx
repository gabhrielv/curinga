import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { i18n } from './i18n'

// Scaffold entry: the design system, providers and router replace this in the app shell task.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <main lang={i18n.language}>
      <h1>{i18n.t('app.name')}</h1>
      <p>{i18n.t('app.tagline')}</p>
    </main>
  </StrictMode>,
)
