import { forwardRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/** The corner (spec §5.12): "Rodada N de M" and the room's pause under it. */
export const Corner = forwardRef<HTMLDivElement, { round: number; total: number; children?: ReactNode }>(
  function Corner({ round, total, children }, ref) {
    const { t } = useTranslation()
    return (
      <div ref={ref} className="bj-corner">
        <span className="bj-round">{t('blackjack.table.hud.roundOf', { round, total })}</span>
        {children}
      </div>
    )
  },
)
