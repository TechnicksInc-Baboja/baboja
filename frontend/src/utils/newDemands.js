/**
 * Helpers for the "N New Demands" banner.
 *
 * The feed polls the public buyer-request list ordered by `-updated_at`.
 * A demand only becomes public after an admin approves it, and approval bumps
 * `updated_at` (not `created_at`). So an older demand approved today must be
 * counted as new even though it is not the newest demand by creation date.
 *
 * To avoid double counting, the page keeps a Set of every demand ID it has
 * already rendered. A poll result is "fresh" only when its ID is not in that
 * Set.
 */

/**
 * Return the demands whose IDs are not already known.
 *
 * `sinceMs` (optional) is the newest `updated_at` the user has already seen,
 * in epoch milliseconds. When provided, an unknown demand is only considered
 * fresh if it was updated after that moment. This keeps older pages the user
 * has not scrolled to from being counted as "new" just because they were
 * updated recently.
 */
export function getFreshDemands(items, knownIds, sinceMs = null) {
  if (!Array.isArray(items)) return []
  const known = knownIds instanceof Set ? knownIds : new Set(knownIds ?? [])
  return items.filter((item) => {
    if (!item || known.has(item.id)) return false
    if (sinceMs != null) {
      const updated = Date.parse(item.updated_at)
      if (Number.isNaN(updated) || updated <= sinceMs) return false
    }
    return true
  })
}

/** Build the next known-ID set after rendering `items`. */
export function addKnownDemands(knownIds, items) {
  const next = new Set(knownIds instanceof Set ? knownIds : (knownIds ?? []))
  if (Array.isArray(items)) {
    for (const item of items) {
      if (item) next.add(item.id)
    }
  }
  return next
}
