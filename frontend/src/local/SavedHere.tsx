import { useTranslation } from 'react-i18next'
import { Panel } from '../design/Panel'

/** Safari erases what a site kept after a week of use without a visit to it. An iPad says it is a Mac. */
const erasesInAWeek = () => /iPhone|iPad/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1)

/** Where the game is kept, said in the settings. */
export function SavedHere() {
  const { t } = useTranslation()
  return (
    <Panel className="flex flex-col gap-2">
      <p>{t('local.saved')}</p>
      {erasesInAWeek() && <p>{t('local.savedIphone')}</p>}
    </Panel>
  )
}
