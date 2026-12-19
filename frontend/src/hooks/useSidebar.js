import { useApp } from '../context/AppContext'

/**
 * useSidebar — sidebar-scoped convenience hook.
 *
 * Prefer this over useApp() in components that only need
 * sidebar state, so their dependency is clear.
 *
 * @returns {{ sidebarOpen: boolean, sidebarCompact: boolean, openCompactSidebar: () => void, closeSidebar: () => void }}
 */
export function useSidebar() {
  const { sidebarOpen, sidebarCompact, openCompactSidebar, closeSidebar } = useApp()
  return { sidebarOpen, sidebarCompact, openCompactSidebar, closeSidebar }
}
