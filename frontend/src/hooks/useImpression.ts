import { useEffect, useRef } from 'react'
import { discoveryService } from '../services'

// Session-level guard: a card that scrolls out and back in stays one report.
// Surfaces are separate signals (the server dedupes per surface), and the
// server also dedupes per actor/day, so refreshes cannot inflate counts.
const reported = new Set<string>()

/**
 * Report an impression once an element is at least half visible.
 * Impressions are deliberately separate from detail views: seeing a card in a
 * feed is interest signal, opening the demand is a much stronger one.
 */
export function useImpression(
  event: string,
  object: string,
  id: number | null | undefined,
  options: { enabled?: boolean; surface?: string | undefined } = {},
) {
  const ref = useRef<HTMLElement | null>(null)
  const enabled = options.enabled !== false
  const surface = options.surface

  useEffect(() => {
    const node = ref.current
    if (!node || !enabled || !id) return undefined
    const key = `${event}:${object}:${id}:${surface ?? ''}`
    if (reported.has(key)) return undefined

    const record = () => {
      if (reported.has(key)) return
      reported.add(key)
      discoveryService.trackEvents({
        event,
        object,
        id,
        ...(surface ? { surface } : {}),
      }).catch(() => {})
    }

    if (typeof IntersectionObserver === 'undefined') {
      record()
      return undefined
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.5)) {
          record()
          observer.disconnect()
        }
      },
      { threshold: [0.5] },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [enabled, event, id, object, surface])

  return ref
}
