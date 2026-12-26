import { createBrowserRouter, type RouteObject } from 'react-router'
import { HubPage } from '../pages/HubPage'
import { LoginPage } from '../pages/LoginPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { RoomPage } from '../pages/RoomPage'
import { SettingsPage } from '../pages/SettingsPage'
import { Solo } from '../pages/Solo'
import { AppShell } from './AppShell'
import { Preferences } from './Preferences'
import { LocalGate } from '../local/LocalGate'
import { LOCAL } from '../local/flag'
import { RequireAuth } from './RequireAuth'

const pages: RouteObject[] = [
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <RequireAuth><HubPage /></RequireAuth> },
      ...(LOCAL ? [] : [{ path: '/entrar', element: <LoginPage /> }]),
      { path: '/config', element: <RequireAuth><SettingsPage /></RequireAuth> },
      { path: '/r/:token', element: <RequireAuth><RoomPage /></RequireAuth> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  // the creditor's desk fills the screen, without the room's header
  { path: '/run', element: <RequireAuth><Solo /></RequireAuth> },
]

export const routes: RouteObject[] = [
  { element: <Preferences />, children: LOCAL ? [{ element: <LocalGate />, children: pages }] : pages },
  // Development pages for the tables' engine (dev builds only: the imports are dropped from production).
  ...(import.meta.env.DEV
    ? [
        { path: '/dev/poker', lazy: async () => ({ Component: (await import('../games/poker/dev/DevPoker')).DevPoker }) },
        { path: '/dev/blackjack', lazy: async () => ({ Component: (await import('../games/blackjack/dev/DevBlackjack')).DevBlackjack }) },
        { path: '/dev/chess', lazy: async () => ({ Component: (await import('../games/chess/dev/DevChess')).DevChess }) },
        { path: '/dev/run', lazy: async () => ({ Component: (await import('../run/dev/DevRun')).DevRun }) },
      ]
    : []),
]

export const router = createBrowserRouter(routes, { basename: import.meta.env.BASE_URL })
