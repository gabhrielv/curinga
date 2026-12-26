import { useTranslation } from 'react-i18next'
import { Link, Outlet } from 'react-router'
import { SalleRoom } from '../design/SalleRoom'
import { LOCAL } from '../local/flag'
import { useMe } from './session'

/** The room around most pages: the Salle Privée and the header. */
export function AppShell() {
  const { t } = useTranslation()
  const { data: me } = useMe()

  // Padding keeps every page inside the room's gold frame (12 px inset, 20 px from sm:).
  return (
    <div className="min-h-dvh px-7 pt-3 pb-[max(env(safe-area-inset-bottom),1.5rem)] sm:px-10 sm:pt-5 sm:pb-8">
      <a
        href="#main"
        className="sr-only rounded-md bg-ivory px-3 py-2 font-bold text-room focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50"
      >
        {t('common.skipToContent')}
      </a>
      <SalleRoom />
      <header className="salle-column mx-auto flex max-w-5xl items-center justify-between gap-4 py-4">
        <Link
          to="/"
          translate="no"
          className="inline-flex min-h-11 items-center font-display text-3xl tracking-wide text-gold-light"
        >
          {t('app.name')}
        </Link>
        {LOCAL && (
          <Link to="/config" className="inline-flex min-h-11 items-center rounded-lg px-3 font-display tracking-wide text-ivory hover:bg-ivory/10">
            {t('settings.title')}
          </Link>
        )}
        {!LOCAL && me && (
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
  )
}
