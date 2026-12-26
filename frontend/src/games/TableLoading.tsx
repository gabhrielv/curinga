import { useTranslation } from 'react-i18next'
import { BevelButton } from '../design/BevelButton'

/** While an engine table's code arrives (chess, poker): the same veil the table shows while it
 * bakes its art. If it never arrives (a deploy, a bad network), a reload brings it. */
export function TableLoading({ failed = false }: { failed?: boolean }) {
  const { t } = useTranslation()
  return (
    <div className="fixed inset-0 z-40 grid place-content-center justify-items-center gap-3.5 bg-room px-4 text-center" role={failed ? 'alert' : 'status'}>
      <h2 className="m-0 font-display text-[2.75rem] font-normal text-gold-light">{t('app.name')}</h2>
      <p className="m-0 text-ivory-dim">{t(failed ? 'chess.loadFailed' : 'chess.loading')}</p>
      {failed && <BevelButton onClick={() => window.location.reload()}>{t('chess.reload')}</BevelButton>}
    </div>
  )
}
