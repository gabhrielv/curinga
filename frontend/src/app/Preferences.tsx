import { MotionConfig } from 'motion/react'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Outlet } from 'react-router'
import { setVolume, unlockAudio } from '../audio/sfx'
import { ChipSprite } from '../design/Chip'
import { setUserReducedMotion } from '../design/motion'
import { detectLocale } from '../i18n'
import { useMe } from './session'

interface Settings {
  volume?: number
  reduced_motion?: boolean
}

/** The account's preferences, applied to every page: the ones in the room and those that fill the screen. */
export function Preferences() {
  const { i18n } = useTranslation()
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
      <ChipSprite />
      <Outlet />
    </MotionConfig>
  )
}
