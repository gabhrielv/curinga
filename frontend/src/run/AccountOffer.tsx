/** A guest's run lives in this browser: said once, when it begins, with a way to keep it. */

import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { USERNAME_RE, useUpgrade } from '../app/session'
import { errorText } from '../net/errors'
import { Paper } from './desk/Paper'
import { ink } from './desk/sounds'
import { useWords } from './desk/words'

export function AccountOffer({ onDone }: { onDone: () => void }) {
  const { t } = useWords()
  const id = useId()
  const [writing, setWriting] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const name = useRef<HTMLInputElement>(null)
  const upgrade = useUpgrade()
  useEffect(() => { if (writing) name.current?.focus({ preventScroll: true }) }, [writing])

  if (upgrade.isSuccess) {
    return (
      <Paper title={t('run.desk.keep.keptTitle')} kind="slip" low yes={{ label: t('run.desk.keep.back'), onPress: onDone }}>
        <p>{t('run.desk.keep.kept')}</p>
      </Paper>
    )
  }
  const no = { label: t('run.desk.keep.no'), onPress: onDone }
  if (!writing) {
    return (
      <Paper title={t('run.desk.keep.title')} kind="slip" low no={no}
        yes={{ label: t('auth.register'), onPress: () => setWriting(true), stays: true }}>
        <p>{t('run.desk.keep.text')}</p>
      </Paper>
    )
  }
  const ready = USERNAME_RE.test(username) && password.length >= 8 && !upgrade.isPending
  const create = () => { if (ready) upgrade.mutate({ username, password }, { onSuccess: () => ink('press') }) }
  const submit = (event: FormEvent) => { event.preventDefault(); create() }
  return (
    <Paper title={t('auth.register')} kind="slip" low no={no} yes={{ label: t('auth.register'), onPress: create, disabled: !ready, stays: true }}>
      <form className="desk-form" noValidate onSubmit={submit}>
        <label htmlFor={`${id}-user`}>{t('auth.username')}</label>
        <input ref={name} id={`${id}-user`} name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={20}
          aria-describedby={`${id}-user-hint`} value={username} onChange={(event) => setUsername(event.target.value)} />
        <small id={`${id}-user-hint`}>{t('auth.usernameHint')}</small>
        <label htmlFor={`${id}-pass`}>{t('auth.password')}</label>
        <input id={`${id}-pass`} name="password" type="password" autoComplete="new-password" maxLength={128}
          aria-describedby={`${id}-pass-hint`} value={password} onChange={(event) => setPassword(event.target.value)} />
        <small id={`${id}-pass-hint`}>{t('auth.passwordHint')}</small>
        {/* Enter sends a form of two fields only when it has a button of its own */}
        <button type="submit" hidden />
      </form>
      {upgrade.error && <p role="alert" className="desk-red">{errorText(t, upgrade.error)}</p>}
    </Paper>
  )
}
