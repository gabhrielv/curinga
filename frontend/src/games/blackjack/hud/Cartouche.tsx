import { forwardRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { CartoucheState } from '../scene/sync'

/** "Na próxima: <b>Limite móvel 19</b> · sua · +1": the event's name stands out. */
function NextText({ text }: { text: string }) {
  const i = text.indexOf(': ')
  if (i < 0) return <>{text}</>
  const tail = text.slice(i + 2), j = tail.indexOf(' · ')
  return <>{text.slice(0, i + 2)}<b>{j < 0 ? tail : tail.slice(0, j)}</b>{j < 0 ? '' : tail.slice(j)}</>
}

/**
 * The chaos cartouche on top (spec §5.9, §5.12): what is active, two joined ("Bêbado 18 + Alvo 19"),
 * with one line of what changes; the "Na próxima" pill under it; a short message that takes its
 * second line for a moment (it never covers the seats). With events off, "Caos desligado · 21 clássico".
 * Under the own-turn rules it keeps the table's rules and who played them, or the round; a tap reads them.
 */
export const Cartouche = forwardRef<HTMLDivElement, { state: CartoucheState | null; chaos: boolean; note: string | null; fire: boolean; onRead?: () => void }>(
  function Cartouche({ state, chaos, note, fire, onRead }, ref) {
    const { t } = useTranslation()
    const on = chaos && state?.on === true
    const message = note ?? state?.message ?? null
    const name = chaos ? state?.name ?? t('blackjack.table.calm.name') : t('blackjack.table.hud.chaosOff')
    const desc = message ?? (chaos ? state?.desc ?? t('blackjack.table.calm.desc') : t('blackjack.table.hud.chaosOffDesc'))
    const next = chaos ? state?.next ?? null : null
    return (
      <div ref={ref} className="bj-chaos-wrap">
        <div className={`bj-chaos${fire ? ' fire' : ''}`} data-state={on ? 'on' : 'off'} data-msg={message ? '' : undefined}
          data-own={state?.round !== undefined ? '' : undefined} data-long={name.length > 26 ? '' : undefined}
          role="status" aria-label={t('blackjack.table.hud.chaos')}>
          <div className="bj-chaos-name">{name}</div>
          <div className="bj-chaos-desc">{desc}</div>
        </div>
        {on && onRead && <button type="button" className="bj-chaos-read" aria-label={t('blackjack.table.hud.readRule')} onClick={onRead} />}
        {next && <div className="bj-next"><NextText text={next} /></div>}
      </div>
    )
  },
)
