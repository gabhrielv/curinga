import { createBrowserRouter, type RouteObject } from 'react-router'
import { HubPage } from '../pages/HubPage'
import { LoginPage } from '../pages/LoginPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { RoomPage } from '../pages/RoomPage'
import { SettingsPage } from '../pages/SettingsPage'
import { AppShell } from './AppShell'
import { RequireAuth } from './RequireAuth'

export const routes: RouteObject[] = [
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <RequireAuth><HubPage /></RequireAuth> },
      { path: '/entrar', element: <LoginPage /> },
      { path: '/config', element: <RequireAuth><SettingsPage /></RequireAuth> },
      { path: '/r/:token', element: <RequireAuth><RoomPage /></RequireAuth> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  // A development page for the poker table's engine (dev builds only: the import is dropped from production).
  ...(import.meta.env.DEV
    ? [{ path: '/dev/poker', lazy: async () => ({ Component: (await import('../games/poker/dev/DevPoker')).DevPoker }) }]
    : []),
]

export const router = createBrowserRouter(routes)
