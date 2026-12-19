import { useEffect, useState } from 'react'
import { dashboardService } from '../../services'
import { buyerRequestService } from '../../services/buyerRequestService'
import { offersService } from '../../services/offersService'
import { useApp } from '../../context/AppContext'

const MAX_PAGES = 25
const BUYER_REQUEST_STATUSES = ['open', 'matched', 'accepted', 'cancelled']
const OFFER_STATUSES = ['pending', 'accepted', 'rejected', 'withdrawn', 'expired']

async function loadAllPages(list, filters = {}) {
  const items = []

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const response = await list({ ...filters, page, page_size: 100 })
    if (Array.isArray(response)) return [...items, ...response]
    if (!Array.isArray(response?.results)) {
      throw new Error('Dashboard data returned an unexpected response.')
    }

    items.push(...response.results)
    if (!response.next) return items
  }

  throw new Error('Dashboard data has too many pages to load.')
}

function countStatuses(items, statuses) {
  return statuses.reduce((counts, status) => {
    counts[status] = items.filter((item) => item.status === status).length
    return counts
  }, {})
}

/**
 * Load the dashboard aggregates and derive the role's status counts from
 * their own requests or offers, matching the mobile dashboard.
 */
export default function useDashboardStats(role) {
  const { user } = useApp()
  const [stats, setStats] = useState(null)
  const [statusBreakdown, setStatusBreakdown] = useState({})
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!user) return undefined
    let cancelled = false
    ;(async () => {
      try {
        const summaryPromise = dashboardService.getStats()
        const summaryData = role === 'seller'
          ? await Promise.all([summaryPromise, loadAllPages(offersService.list)])
          : await Promise.all([
              summaryPromise,
              loadAllPages(buyerRequestService.list, { buyer: 'me' }),
              loadAllPages(offersService.list, { role: 'buyer' }),
            ])
        const summary = summaryData[0]
        const items = summaryData[1]
        const receivedOffers = role === 'seller' ? [] : summaryData[2]
        const statuses = role === 'seller'
          ? countStatuses(items, OFFER_STATUSES)
          : countStatuses(items, BUYER_REQUEST_STATUSES)
        const roleSummary = role === 'seller'
          ? summary
          : {
              ...summary,
              buyer: {
                ...summary?.buyer,
                pending_offers: receivedOffers.filter((offer) => offer.status === 'pending').length,
              },
            }

        if (!cancelled) {
          setStats(roleSummary)
          setStatusBreakdown(statuses)
          setFailed(false)
        }
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => { cancelled = true }
  }, [role, user])

  return { stats, statusBreakdown, failed }
}
