import '@fontsource-variable/rubik'
import '@fontsource/pixelify-sans/400.css'
import '@fontsource/pixelify-sans/700.css'
import './index.css'
import './i18n'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { DesignPreview } from './design/DesignPreview'

// The app shell task replaces the preview with providers and the router.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DesignPreview />
  </StrictMode>,
)
