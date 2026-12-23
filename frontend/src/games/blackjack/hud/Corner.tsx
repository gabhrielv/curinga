import { forwardRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/** The corner (spec §5.12): "Rodada N de M" and the room's pause under it. While the cartouche says the
 * round (`said`: own-turn rules, no rule of the table on) it is not written twice; its room stays. */
export const Corner = forwardRef<HTMLDivElement, { round: number; total: number; said?: boolean; children?: ReactNode }>(
  function Corner({ round, total, said = false, children }, ref) {
    const { t } = useTranslation()
    return (
      <div ref={ref} className="bj-corner">
        <span className="bj-round" hidden={said}>{t('blackjack.table.hud.roundOf', { round, total })}</span>
        {children}
      </div>
    )
  },
)
