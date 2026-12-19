import { createContext, useContext, useState, useCallback } from 'react'

const RightPanelContext = createContext(null)

export function RightPanelProvider({ children }) {
  const [isOpen, setIsOpen] = useState(false)
  const [panelContent, setPanelContentRaw] = useState(null)
  const [panelClassName, setPanelClassName] = useState('')
  const [panelTitle, setPanelTitle] = useState('Panel')
  const [mobileOnly, setMobileOnly] = useState(false)

  const open = useCallback(() => setIsOpen(true), [])
  const close = useCallback(() => setIsOpen(false), [])
  const toggle = useCallback(() => setIsOpen((p) => !p), [])

  const setPanelContent = useCallback((content, className = '', title = 'Panel', isMobileOnly = false) => {
    setPanelContentRaw(content)
    setPanelClassName(className)
    setPanelTitle(title)
    setMobileOnly(isMobileOnly)
  }, [])

  const hasContent = panelContent !== null

  return (
    <RightPanelContext.Provider value={{ isOpen, open, close, toggle, hasContent, panelContent, panelClassName, panelTitle, mobileOnly, setPanelContent }}>
      {children}
    </RightPanelContext.Provider>
  )
}

// Provider and its hook live together on purpose; exporting both only
// affects Fast Refresh granularity for this one module.
// eslint-disable-next-line react/only-export-components
export function useRightPanel() {
  const ctx = useContext(RightPanelContext)
  if (!ctx) throw new Error('useRightPanel must be used within RightPanelProvider')
  return ctx
}
