import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router'
import { USERNAME_RE, useGuest, useLogin, useRegister } from '../app/session'
import { BevelButton } from '../design/BevelButton'
import { cx } from '../design/cx'
import { FIELD } from '../design/fields'
import { Panel } from '../design/Panel'
import { errorText } from '../net/errors'

type Mode = 'login' | 'register'

/** Only paths on this site: "/config" yes; "//host" and "/\host" (another origin) no. */
function safeNext(raw: string | null): string {
  return raw !== null && /^\/(?![/\\])/.test(raw) ? raw : '/'
}

export function LoginPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const id = useId()
  const [mode, setMode] = useState<Mode>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const login = useLogin()
  const register = useRegister()
  const guest = useGuest()
  const active = mode === 'login' ? login : register
  const error = active.error ?? guest.error
  const invalid = mode === 'register' && (!USERNAME_RE.test(username) || password.length < 8)
  const done = { onSuccess: () => navigate(next, { replace: true }) }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    active.mutate({ username, password }, done)
  }

  return (
    <Panel className="mx-auto mt-6 flex max-w-sm flex-col gap-4">
      <div className="flex flex-col items-center gap-1 text-center">
        <h1 className="font-display text-3xl text-gold-light">{t('auth.title')}</h1>
        <p translate="no" className="text-xs font-semibold uppercase tracking-[0.4em] text-gold">Salle Privée</p>
      </div>
      {/* A switch between two forms, not two more gold buttons: the submit is the one primary action. */}
      <div role="tablist" className="grid grid-cols-2 gap-1 rounded-full border border-gold/45 p-1">
        {(['login', 'register'] as const).map((m) => (
          <button
            key={m}
            type="button"
            id={`${id}-${m}`}
            role="tab"
            aria-selected={mode === m}
            aria-controls={`${id}-panel`}
            onClick={() => setMode(m)}
            className={cx('min-h-11 rounded-full px-3 text-sm font-bold transition-colors duration-150',
              mode === m ? 'bg-gold/20 text-gold-light' : 'text-ivory-dim hover:text-ivory')}
          >
            {t(m === 'login' ? 'auth.login' : 'auth.register')}
          </button>
        ))}
      </div>
      <form id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${mode}`} onSubmit={submit} className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-user`} className="text-sm">{t('auth.username')}</label>
          <input
            id={`${id}-user`}
            name="username"
            className={FIELD}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            aria-describedby={mode === 'register' ? `${id}-user-hint` : undefined}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            maxLength={20}
            required
          />
          {mode === 'register' && <span id={`${id}-user-hint`} className="text-sm text-ivory-dim">{t('auth.usernameHint')}</span>}
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-pass`} className="text-sm">{t('auth.password')}</label>
          <input
            id={`${id}-pass`}
            name="password"
            type="password"
            className={FIELD}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            aria-describedby={mode === 'register' ? `${id}-pass-hint` : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            maxLength={128}
            required
          />
          {mode === 'register' && <span id={`${id}-pass-hint`} className="text-sm text-ivory-dim">{t('auth.passwordHint')}</span>}
        </div>
        {error && <p role="alert" className="text-sm text-danger">{errorText(t, error)}</p>}
        <BevelButton type="submit" disabled={invalid || active.isPending}>
          {t(mode === 'login' ? 'auth.login' : 'auth.register')}
        </BevelButton>
      </form>
      <BevelButton variant="secondary" disabled={guest.isPending} onClick={() => guest.mutate(undefined, done)}>
        {t('auth.guest')}
      </BevelButton>
    </Panel>
  )
}
