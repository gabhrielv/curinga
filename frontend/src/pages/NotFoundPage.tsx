import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { Panel } from '../design/Panel'

export function NotFoundPage() {
  const { t } = useTranslation()
  return (
    <Panel className="mx-auto mt-6 flex max-w-sm flex-col gap-3">
      <h1 className="font-display text-2xl tracking-wide">{t('notFound.title')}</h1>
      <p className="text-ivory-dim">{t('notFound.body')}</p>
      <Link to="/" className="inline-flex min-h-11 items-center font-display tracking-wide underline underline-offset-4">
        {t('notFound.back')}
      </Link>
    </Panel>
  )
}
