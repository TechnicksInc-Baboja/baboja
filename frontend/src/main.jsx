import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { GoogleOAuthProvider } from '@react-oauth/google'
import ErrorBoundary from './components/ErrorBoundary'
import { router } from './router'
import './styles/global.css'
import './styles/design-system.css'
import './styles/design-system-v3.css'
import './styles/stories.css'

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '642768036963-lir8nq4nglqcaofmuul1m6ochd3agrqe.apps.googleusercontent.com'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})

/**
 * Fades out the boot preloader (web) and the mobile splash screen from
 * index.html once React has painted. Presentation only — no app behaviour.
 */
// eslint-disable-next-line react/only-export-components
function DismissBootPreloader() {
  useEffect(() => {
    const timers = []

    const preloader = document.getElementById('app-preloader')
    if (preloader) {
      preloader.classList.add('app-preloader--hide')
      timers.push(setTimeout(() => preloader.remove(), 350))
    }

    const splash = document.getElementById('app-splash')
    if (splash) {
      if (splash.classList.contains('app-splash--show')) {
        splash.classList.add('app-splash--hide')
        timers.push(setTimeout(() => splash.remove(), 450))
      } else {
        splash.remove()
      }
      try { sessionStorage.setItem('rd_splash_seen', '1') } catch { /* ignore */ }
    }

    return () => timers.forEach(clearTimeout)
  }, [])
  return null
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
        <QueryClientProvider client={queryClient}>
          <DismissBootPreloader />
          <RouterProvider router={router} />
        </QueryClientProvider>
      </GoogleOAuthProvider>
    </ErrorBoundary>
  </StrictMode>
)