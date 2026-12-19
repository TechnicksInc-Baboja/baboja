import { useState, useCallback } from 'react'

/**
 * useApi — generic data-fetching hook.
 *
 * Wraps any async service function and tracks
 * loading / error / data state automatically.
 *
 * @template T
 * @param {(...args: unknown[]) => Promise<T>} serviceFn
 * @returns {{ data: T|null, loading: boolean, error: string|null, execute: (...args) => Promise<void>, reset: () => void }}
 *
 * @example
 *   const { data, loading, error, execute } = useApi(buyerRequestsService.list)
 *   useEffect(() => { execute({ page: 1 }) }, [])
 */
export function useApi(serviceFn) {
  const [data,    setData]    = useState(null)
  const [loading, setLoading] = useState(false)
  const [error,   setError]   = useState(null)

  const execute = useCallback(async (...args) => {
    setLoading(true)
    setError(null)
    try {
      const result = await serviceFn(...args)
      setData(result)
      return result
    } catch (err) {
      // Record it for the UI *and* re-throw so callers can also react
      // (-modal forms, toasts). The error state stays authoritative.
      setError(err?.message ?? 'An unexpected error occurred')
      throw err
    } finally {
      setLoading(false)
    }
  }, [serviceFn])

  const reset = useCallback(() => {
    setData(null)
    setError(null)
    setLoading(false)
  }, [])

  return { data, loading, error, execute, reset }
}
