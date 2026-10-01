import { createBrowserRouter, type RouteObject } from 'react-router'
import { HubPage } from '../pages/HubPage'
import { LoginPage } from '../pages/LoginPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { RoomPage } from '../pages/RoomPage'
import { SettingsPage } from '../pages/SettingsPage'
import { AppShell } from './AppShell'
import { RequireAuth } from './RequireAuth'

// The replay route (/replay/:id) arrives with its page.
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
]

export const router = createBrowserRouter(routes)
