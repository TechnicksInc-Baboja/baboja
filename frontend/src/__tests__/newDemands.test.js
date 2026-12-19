// Regression: the "N New Demands" banner counted the single newest demand by
// `created_at`. A demand approved later keeps its old `created_at`, so it never
// showed up. These helpers diff poll results by ID (and update time) instead.
import { describe, it, expect } from 'vitest'

import { getFreshDemands, addKnownDemands } from '../utils/newDemands'

const demand = (id, updated_at = null) => ({ id, updated_at })

describe('getFreshDemands', () => {
  it('returns only demands whose IDs are not known', () => {
    const items = [demand(70), demand(81), demand(68)]
    const fresh = getFreshDemands(items, new Set([81, 68]))
    expect(fresh.map((d) => d.id)).toEqual([70])
  })

  it('accepts an array of known IDs as well as a Set', () => {
    const items = [demand(1), demand(2)]
    expect(getFreshDemands(items, [1]).map((d) => d.id)).toEqual([2])
  })

  it('ignores demands updated before the newest update already seen', () => {
    const baseline = Date.parse('2026-07-11T14:07:48.932Z')
    const items = [
      demand(70, '2026-07-04T07:20:57.000Z'), // old page-2 demand, not new
      demand(90, '2026-11-12T09:00:00.000Z'), // just approved
    ]
    expect(getFreshDemands(items, new Set(), baseline).map((d) => d.id)).toEqual([90])
  })

  it('treats a demand as fresh when it was updated exactly after the baseline', () => {
    const baseline = Date.parse('2026-07-11T14:07:48.932Z')
    const items = [demand(90, '2026-07-11T14:07:48.933Z')]
    expect(getFreshDemands(items, new Set(), baseline).map((d) => d.id)).toEqual([90])
  })

  it('returns an empty array for missing or malformed input', () => {
    expect(getFreshDemands(null, new Set())).toEqual([])
    expect(getFreshDemands(undefined, new Set())).toEqual([])
    expect(getFreshDemands([], new Set())).toEqual([])
  })

  it('drops null entries', () => {
    expect(getFreshDemands([null, demand(3)], new Set())).toEqual([demand(3)])
  })
})

describe('addKnownDemands', () => {
  it('returns a new set containing the previous and new IDs', () => {
    const before = new Set([1])
    const after = addKnownDemands(before, [demand(2), demand(3)])
    expect([...after].sort()).toEqual([1, 2, 3])
    expect([...before]).toEqual([1]) // does not mutate the input
  })

  it('accepts an array as the previous value', () => {
    expect([...addKnownDemands([1], [demand(2)])].sort()).toEqual([1, 2])
  })

  it('ignores null items and missing input', () => {
    expect([...addKnownDemands(new Set(), [null, demand(5)])]).toEqual([5])
    expect([...addKnownDemands(null, null)]).toEqual([])
  })
})
