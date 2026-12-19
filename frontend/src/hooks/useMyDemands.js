import { useCallback, useEffect, useState } from 'react'
import { buyerRequestService } from '../services'

/**
 * The signed-in buyer's own demands, shared by the Story and Reel composers.
 * Exposes a retry callback so a failed list load is recoverable in place
 * instead of looking like "no demands yet".
 */
export function useMyDemands({ enabled = true } = {}) {
  const [demands, setDemands] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)

  const retry = useCallback(() => setReloadKey((value) => value + 1), [])

  useEffect(() => {
    let active = true
    if (!enabled) {
      setDemands([])
      setLoading(false)
      setError(null)
      return () => { active = false }
    }

    setLoading(true)
    setError(null)
    buyerRequestService.list({ buyer: 'me', page_size: 100 })
      .then((res) => {
        if (!active) return
        setDemands(Array.isArray(res) ? res : (res?.results ?? []))
      })
      .catch((err) => {
        if (!active) return
        setDemands([])
        setError(err?.message || 'Could not load your demands.')
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [enabled, reloadKey])

  return { demands, loading, error, retry }
}
