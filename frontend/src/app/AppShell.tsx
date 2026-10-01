import { MotionConfig } from 'motion/react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Outlet } from 'react-router'
import { setVolume, unlockAudio } from '../audio/sfx'
import { CrtOverlay } from '../design/CrtOverlay'
import { setUserReducedMotion } from '../design/motion'
import { SwirlBackground } from '../design/SwirlBackground'
import { detectLocale } from '../i18n'
import { useMe } from './session'

interface Settings {
  crt?: boolean
  volume?: number
  reduced_motion?: boolean
}

/** The room around every page: swirl, CRT film, header, and the account's preferences applied. */
export function AppShell() {
  const { t, i18n } = useTranslation()
  const { data: me } = useMe()
  const settings = (me?.settings ?? {}) as Settings
  const reduceMotion = settings.reduced_motion === true

  // The i18n module keeps <html lang> in step with every language change.
  useEffect(() => void i18n.changeLanguage(detectLocale(me?.locale)), [me?.locale, i18n])
  useEffect(() => setVolume(settings.volume ?? 0.6), [settings.volume])
  // Account setting: particles and <html data-reduced-motion> (CSS). MotionConfig covers Motion.
  useEffect(() => setUserReducedMotion(reduceMotion ? true : null), [reduceMotion])

  useEffect(() => {
    const unlock = () => unlockAudio()
    window.addEventListener('pointerdown', unlock, { once: true })
    window.addEventListener('keydown', unlock, { once: true })
    return () => {
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [])

  return (
    <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>
      <div className="min-h-dvh px-4 pb-[env(safe-area-inset-bottom)]">
        <a
          href="#main"
          className="sr-only rounded-md bg-ink px-3 py-2 font-bold text-night focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50"
        >
          {t('common.skipToContent')}
        </a>
        <SwirlBackground />
        <CrtOverlay enabled={settings.crt ?? true} />
        <header className="mx-auto flex max-w-5xl items-center justify-between gap-4 py-4">
          <Link
            to="/"
            translate="no"
            className="inline-flex min-h-11 items-center font-display text-3xl tracking-wide drop-shadow-[0_3px_0_rgb(0_0_0)]"
          >
            {t('app.name')}
          </Link>
          {me && (
            <Link
              to="/config"
              aria-label={t('common.account', { name: me.is_guest ? t('common.guest') : me.username })}
              className="inline-flex min-h-11 max-w-[50%] items-center truncate rounded-lg px-3 font-display tracking-wide text-ink hover:bg-ink/10"
            >
              {me.is_guest ? t('common.guest') : me.username}
            </Link>
          )}
        </header>
        <main id="main" tabIndex={-1} className="mx-auto max-w-5xl pb-8">
          <Outlet />
        </main>
      </div>
    </MotionConfig>
  )
}
