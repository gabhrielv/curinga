import { MotionConfig } from 'motion/react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Outlet } from 'react-router'
import { setVolume, unlockAudio } from '../audio/sfx'
import { ChipSprite } from '../design/Chip'
import { setUserReducedMotion } from '../design/motion'
import { SalleRoom } from '../design/SalleRoom'
import { detectLocale } from '../i18n'
import { useMe } from './session'

interface Settings {
  volume?: number
  reduced_motion?: boolean
}

/** The room around every page: the Salle Privée, the header, and the account's preferences applied. */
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
      {/* Padding keeps every page inside the room's gold frame (12 px inset, 20 px from sm:). */}
      <div className="min-h-dvh px-7 pt-3 pb-[max(env(safe-area-inset-bottom),1.5rem)] sm:px-10 sm:pt-5 sm:pb-8">
        <a
          href="#main"
          className="sr-only rounded-md bg-ivory px-3 py-2 font-bold text-room focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50"
        >
          {t('common.skipToContent')}
        </a>
        <SalleRoom />
        <ChipSprite />
        <header className="salle-column mx-auto flex max-w-5xl items-center justify-between gap-4 py-4">
          <Link
            to="/"
            translate="no"
            className="inline-flex min-h-11 items-center font-display text-3xl tracking-wide text-gold-light"
          >
            {t('app.name')}
          </Link>
          {me && (
            <Link
              to="/config"
              aria-label={t('common.account', { name: me.is_guest ? t('common.guest') : me.username })}
              className="inline-flex min-h-11 max-w-[50%] items-center truncate rounded-lg px-3 font-display tracking-wide text-ivory hover:bg-ivory/10"
            >
              {me.is_guest ? t('common.guest') : me.username}
            </Link>
          )}
        </header>
        <main id="main" tabIndex={-1} className="salle-column mx-auto max-w-5xl pb-8">
          <Outlet />
        </main>
      </div>
    </MotionConfig>
  )
}
