import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation } from 'react-router'
import { LOCAL } from '../local/flag'
import { useMe } from './session'

/** Sends signed-out players to /entrar, remembering where they were going. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const { data: me, isPending } = useMe()
  const location = useLocation()
  if (LOCAL) return <>{children}</> // the only player there is
  if (isPending) return <p className="font-display tracking-wide">{t('common.loading')}</p>
  if (!me) return <Navigate to={`/entrar?next=${encodeURIComponent(location.pathname)}`} replace />
  return <>{children}</>
}
