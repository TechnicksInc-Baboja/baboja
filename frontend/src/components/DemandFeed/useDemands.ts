import { useQuery } from '@tanstack/react-query'
import { buyerRequestService } from '../../services'

interface Filters {
  page: number
  search: string
  category: string
  location: string
  sortBy: string
}

export function useDemands(filters: Filters) {
  const params: Record<string, string | number> = {
    page: filters.page,
    page_size: 20,
    ordering: filters.sortBy === 'oldest' ? 'created_at' : filters.sortBy === 'bids' ? '-offer_count' : '-created_at',
  }
  if (filters.search) params.search = filters.search
  if (filters.category) params.category = filters.category
  if (filters.location) params.location = filters.location

  return useQuery({
    queryKey: ['demands', filters],
    queryFn: async () => {
      const res = await buyerRequestService.list(params)
      return res as { results: any[]; count: number }
    },
    staleTime: 30_000,
    retry: 1,
  })
}
