import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useRightPanel } from '../context/RightPanelContext'

function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches)

  useEffect(() => {
    const mq = window.matchMedia(query)
    const handler = (e) => setMatches(e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [query])

  return matches
}

export default function RightPanel() {
  const { isOpen, close, panelContent, panelClassName, panelTitle, mobileOnly } = useRightPanel()
  const isMobile = useMediaQuery('(max-width: 600px)')
  const drawerRef = useRef(null)
  const previousFocusRef = useRef(null)

  // Escape key handler
  useEffect(() => {
    if (!isOpen || !isMobile) return
    const handler = (e) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [isOpen, isMobile, close])

  // Focus trap — keep focus inside drawer when open
  useEffect(() => {
    if (!isOpen || !isMobile) return
    previousFocusRef.current = document.activeElement
    const timer = setTimeout(() => {
      drawerRef.current?.focus()
    }, 100)
    return () => {
      clearTimeout(timer)
      previousFocusRef.current?.focus()
    }
  }, [isOpen, isMobile])

  // Scroll lock
  useEffect(() => {
    if (!isOpen || !isMobile) return
    const scrollY = window.scrollY
    document.body.style.overflow = 'hidden'
    document.body.style.position = 'fixed'
    document.body.style.top = `-${scrollY}px`
    document.body.style.width = '100%'

    return () => {
      document.body.style.overflow = ''
      document.body.style.position = ''
      document.body.style.top = ''
      document.body.style.width = ''
      window.scrollTo(0, scrollY)
    }
  }, [isOpen, isMobile])

  // Desktop: render as a normal sidebar only when there's content
  if (!isMobile) {
    if (!panelContent || mobileOnly) return null
    return (
      <aside className={`page-right ${panelClassName}`.trim()}>
        {panelContent}
      </aside>
    )
  }

  // Mobile: render drawer via portal
  return (
    <>
      {isOpen && createPortal(
        <div className="rp-drawer-group">
          <div className="rp-overlay" onClick={close} aria-hidden="true" />
          <aside
            ref={drawerRef}
            className="rp-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={panelTitle}
            tabIndex={-1}
          >
            <div className="rp-drawer-header">
              <h3 className="rp-drawer-title">{panelTitle}</h3>
              <button className="rp-drawer-close" onClick={close} aria-label="Close panel">
                <X size={18} />
              </button>
            </div>
            <div className="rp-drawer-body">
              {panelContent || <p style={{ padding: 16, color: 'var(--gray-400)', textAlign: 'center' }}>No panel content</p>}
            </div>
          </aside>
        </div>,
        document.body
      )}
    </>
  )
}