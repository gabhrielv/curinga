import { createBrowserRouter, type RouteObject } from 'react-router'
import { HubPage } from '../pages/HubPage'
import { LoginPage } from '../pages/LoginPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { SettingsPage } from '../pages/SettingsPage'
import { AppShell } from './AppShell'
import { RequireAuth } from './RequireAuth'

// The room (/r/:token) and replay (/replay/:id) routes arrive with their pages.
export const routes: RouteObject[] = [
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <RequireAuth><HubPage /></RequireAuth> },
      { path: '/entrar', element: <LoginPage /> },
      { path: '/config', element: <RequireAuth><SettingsPage /></RequireAuth> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]

export const router = createBrowserRouter(routes)
