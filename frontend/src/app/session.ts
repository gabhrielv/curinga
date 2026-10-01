import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { detectLocale, i18n } from '../i18n'
import { api, unwrap } from '../net/api'
import { ApiError } from '../net/errors'
import type { components } from '../net/schema'

export type Me = components['schemas']['MeOut']
export type Credentials = components['schemas']['CredentialsIn']
export type MePatch = components['schemas']['MePatch']

export const ME_KEY = ['me'] as const

export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: async (): Promise<Me | null> => {
      try {
        return await unwrap(api.GET('/api/me'))
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null
        throw err
      }
    },
    staleTime: 60_000,
  })
}

function useSessionMutation<TVars>(fn: (vars: TVars) => Promise<Me | undefined>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: (me) => client.setQueryData(ME_KEY, me ?? null),
  })
}

/**
 * The server starts every new account in PT-BR. A visitor who was reading the site in English
 * keeps English: the new account takes the language on screen. Best effort; the account exists
 * either way.
 */
async function keepLanguage(me: Me): Promise<Me> {
  const locale = detectLocale(i18n.language)
  if (me.locale === locale) return me
  try {
    return await unwrap(api.PATCH('/api/me', { body: { locale } }))
  } catch {
    return me
  }
}

export const useLogin = () =>
  useSessionMutation((body: { username: string; password: string }) => unwrap(api.POST('/api/auth/login', { body })))
export const useRegister = () =>
  useSessionMutation(async (body: Credentials) => keepLanguage(await unwrap(api.POST('/api/auth/register', { body }))))
export const useGuest = () => useSessionMutation(async () => keepLanguage(await unwrap(api.POST('/api/auth/guest'))))
export const useUpgrade = () =>
  useSessionMutation((body: Credentials) => unwrap(api.POST('/api/auth/upgrade', { body })))
export const useUpdateMe = () => useSessionMutation((body: MePatch) => unwrap(api.PATCH('/api/me', { body })))
/**
 * Signs out, leaves the page, and only then forgets the session. `leave` must navigate with
 * `flushSync`: forgetting first would let RequireAuth send the player to /entrar?next=<this page>,
 * and the next sign-in on this device would land back here.
 */
export function useLogout(leave: () => void) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      await unwrap(api.POST('/api/auth/logout'))
    },
    onSuccess: () => {
      leave()
      client.setQueryData(ME_KEY, null)
    },
  })
}

export const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/
