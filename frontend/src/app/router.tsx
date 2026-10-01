import { createBrowserRouter, type RouteObject } from 'react-router'
import { HubPage } from '../pages/HubPage'
import { LoginPage } from '../pages/LoginPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { ReplayPage } from '../pages/ReplayPage'
import { RoomPage } from '../pages/RoomPage'
import { SettingsPage } from '../pages/SettingsPage'
import { AppShell } from './AppShell'
import { RequireAuth } from './RequireAuth'

// Replays are public: anyone with the link can watch and verify a finished match.
export const routes: RouteObject[] = [
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <RequireAuth><HubPage /></RequireAuth> },
      { path: '/entrar', element: <LoginPage /> },
      { path: '/config', element: <RequireAuth><SettingsPage /></RequireAuth> },
      { path: '/r/:token', element: <RequireAuth><RoomPage /></RequireAuth> },
      { path: '/replay/:id', element: <ReplayPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]

export const router = createBrowserRouter(routes)
