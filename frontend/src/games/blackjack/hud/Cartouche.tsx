import { useTranslation } from 'react-i18next'
import type { CartoucheState } from '../scene/sync'

/**
 * The chaos cartouche on top (DESIGN §12 "The cards on my own turn"): the collective cards in play, two
 * joined ("Bêbado 18 + Limite 19"), with what changes and who played them, or the round; a short message
 * takes its second line for a moment (it never covers the seats), and a tap reads the rules in play. With
 * events off, "Caos desligado · 21 clássico".
 */
export function Cartouche({ state, chaos, note, fire, onRead }: { state: CartoucheState | null; chaos: boolean; note: string | null; fire: boolean; onRead?: () => void }) {
  const { t } = useTranslation()
  const on = chaos && state?.on === true
  const message = note ?? state?.message ?? null
  const name = chaos ? state?.name ?? '' : t('blackjack.table.hud.chaosOff')
  const desc = message ?? (chaos ? state?.desc ?? t('blackjack.table.calm') : t('blackjack.table.hud.chaosOffDesc'))
  return (
    <div className="bj-chaos-wrap">
      <div className={`bj-chaos${fire ? ' fire' : ''}`} data-state={on ? 'on' : 'off'} data-msg={message ? '' : undefined}
        data-long={name.length > 26 ? '' : undefined} role="status" aria-label={t('blackjack.table.hud.chaos')}>
        <div className="bj-chaos-name">{name}</div>
        <div className="bj-chaos-desc">{desc}</div>
      </div>
      {on && onRead && <button type="button" className="bj-chaos-read" aria-label={t('blackjack.table.hud.readRule')} onClick={onRead} />}
    </div>
  )
}
