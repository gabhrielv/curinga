import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { USERNAME_RE, useLogout, useMe, useUpdateMe, useUpgrade } from '../app/session'
import { BevelButton } from '../design/BevelButton'
import { CONTROL, FIELD } from '../design/fields'
import { Panel } from '../design/Panel'
import { LOCALES, type Locale } from '../i18n'
import { errorText } from '../net/errors'

const LANGUAGE_NAMES: Record<Locale, string> = { 'pt-BR': 'Português (Brasil)', en: 'English' }

interface Settings {
  crt?: boolean
  volume?: number
  reduced_motion?: boolean
}

export function SettingsPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const id = useId()
  const { data: me } = useMe()
  const update = useUpdateMe()
  const upgrade = useUpgrade()
  const logout = useLogout(() => navigate('/entrar', { replace: true, flushSync: true }))
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  if (!me) return null
  const settings = me.settings as Settings
  const volume = settings.volume ?? 0.6

  const saveUpgrade = (event: FormEvent) => {
    event.preventDefault()
    upgrade.mutate({ username, password })
  }

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <h1 className="font-display text-[clamp(2rem,6vw,2.75rem)] tracking-wide">{t('settings.title')}</h1>
      <Panel className="flex flex-col gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-locale`} className="text-sm">{t('settings.language')}</label>
          <select id={`${id}-locale`} className={FIELD} value={me.locale}
            onChange={(e) => update.mutate({ locale: e.target.value as Locale })}>
            {LOCALES.map((locale) => <option key={locale} value={locale} lang={locale}>{LANGUAGE_NAMES[locale]}</option>)}
          </select>
        </div>
        <label className="flex min-h-11 items-center justify-between gap-3">
          {t('settings.crt')}
          <input type="checkbox" className={`size-5 ${CONTROL}`} checked={settings.crt ?? true}
            onChange={(e) => update.mutate({ settings: { crt: e.target.checked } })} />
        </label>
        <label className="flex min-h-11 items-center justify-between gap-3">
          {t('settings.reducedMotion')}
          <input type="checkbox" className={`size-5 ${CONTROL}`} checked={settings.reduced_motion ?? false}
            onChange={(e) => update.mutate({ settings: { reduced_motion: e.target.checked } })} />
        </label>
        <label className="flex min-h-11 items-center justify-between gap-3">
          {t('settings.volume')}
          <input type="range" className={`w-40 ${CONTROL}`} min={0} max={1} step={0.1} value={volume}
            aria-valuetext={`${Math.round(volume * 100)}%`}
            onChange={(e) => update.mutate({ settings: { volume: Number(e.target.value) } })} />
        </label>
        {update.error && <p role="alert" className="text-sm text-danger">{errorText(t, update.error)}</p>}
      </Panel>
      {me.is_guest && (
        <Panel>
          <h2 className="mb-3 font-display text-xl tracking-wide">{t('auth.upgradeTitle')}</h2>
          <form onSubmit={saveUpgrade} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-user`} className="text-sm">{t('auth.username')}</label>
              <input id={`${id}-user`} name="username" className={FIELD} autoComplete="username" autoCapitalize="none"
                spellCheck={false} aria-describedby={`${id}-user-hint`} value={username}
                onChange={(e) => setUsername(e.target.value)} maxLength={20} />
              <span id={`${id}-user-hint`} className="text-sm text-ink-dim">{t('auth.usernameHint')}</span>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-pass`} className="text-sm">{t('auth.password')}</label>
              <input id={`${id}-pass`} name="password" type="password" className={FIELD} autoComplete="new-password"
                aria-describedby={`${id}-pass-hint`} value={password}
                onChange={(e) => setPassword(e.target.value)} maxLength={128} />
              <span id={`${id}-pass-hint`} className="text-sm text-ink-dim">{t('auth.passwordHint')}</span>
            </div>
            {upgrade.error && <p role="alert" className="text-sm text-danger">{errorText(t, upgrade.error)}</p>}
            <BevelButton type="submit" disabled={!USERNAME_RE.test(username) || password.length < 8 || upgrade.isPending}>
              {t('auth.upgrade')}
            </BevelButton>
          </form>
        </Panel>
      )}
      <div className="flex flex-col gap-2">
        {me.is_guest && <p id={`${id}-logout-hint`} className="text-ink-dim">{t('auth.guestLogoutHint')}</p>}
        <BevelButton variant="red" disabled={logout.isPending}
          aria-describedby={me.is_guest ? `${id}-logout-hint` : undefined}
          onClick={() => logout.mutate()}>
          {t('auth.logout')}
        </BevelButton>
      </div>
    </div>
  )
}
