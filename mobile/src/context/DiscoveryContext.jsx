import { createContext, useContext, useEffect, useMemo, useState } from 'react'

import { fetchDiscoveryStatus } from '../services/api/discovery'

const DiscoveryContext = createContext(null)

// Match the website: a slow status request must not hide working surfaces.
const DEFAULT_DISCOVERY_FLAGS = {
  feed_enabled: true,
  explore_enabled: true,
  stories_enabled: true,
  reels_enabled: true,
  behavioural_personalisation_enabled: true,
  trending_demands_enabled: true,
  ranking_enabled: true,
  ranking_mode: 'ranked',
}

export function DiscoveryProvider({ children }) {
  const [discoveryFlags, setDiscoveryFlags] = useState(DEFAULT_DISCOVERY_FLAGS)

  useEffect(() => {
    let active = true
    fetchDiscoveryStatus()
      .then((data) => {
        if (active && data && typeof data === 'object') {
          setDiscoveryFlags((current) => ({ ...current, ...data }))
        }
      })
      .catch(() => {})
    return () => { active = false }
  }, [])

  const value = useMemo(() => ({ discoveryFlags }), [discoveryFlags])

  return <DiscoveryContext.Provider value={value}>{children}</DiscoveryContext.Provider>
}

export function useDiscoveryFlags() {
  const context = useContext(DiscoveryContext)
  if (!context) throw new Error('useDiscoveryFlags must be used inside DiscoveryProvider')
  return context
}
