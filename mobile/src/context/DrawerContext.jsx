// Shared state for the full navigation drawer and compact side rail.
//
// The drawer is a lightweight overlay rendered once at the app root. The rail
// is hidden by default; its visibility and expanded state are shared with the
// app header and navigation component.
import { createContext, useCallback, useContext, useMemo, useState } from 'react'

const DrawerContext = createContext(null)

export function DrawerProvider({ children }) {
  const [isOpen, setIsOpen] = useState(false)
  const [isRailVisible, setIsRailVisible] = useState(false)
  const [isRailExpanded, setIsRailExpanded] = useState(false)

  const open = useCallback(() => setIsOpen(true), [])
  const close = useCallback(() => setIsOpen(false), [])
  const toggle = useCallback(() => setIsOpen((current) => !current), [])
  const toggleRail = useCallback(() => {
    if (isRailVisible) {
      setIsRailVisible(false)
      setIsRailExpanded(false)
      return
    }
    setIsRailVisible(true)
    setIsRailExpanded(false)
  }, [isRailVisible])
  const closeRail = useCallback(() => {
    setIsRailVisible(false)
    setIsRailExpanded(false)
  }, [])
  const toggleRailExpanded = useCallback(() => {
    setIsRailVisible(true)
    setIsRailExpanded((current) => !current)
  }, [])

  const value = useMemo(
    () => ({
      isOpen,
      open,
      close,
      toggle,
      isRailVisible,
      isRailExpanded,
      toggleRail,
      closeRail,
      toggleRailExpanded,
    }),
    [
      isOpen,
      open,
      close,
      toggle,
      isRailVisible,
      isRailExpanded,
      toggleRail,
      closeRail,
      toggleRailExpanded,
    ],
  )

  return <DrawerContext.Provider value={value}>{children}</DrawerContext.Provider>
}

export function useDrawer() {
  const ctx = useContext(DrawerContext)
  if (!ctx) throw new Error('useDrawer must be used within a DrawerProvider')
  return ctx
}
