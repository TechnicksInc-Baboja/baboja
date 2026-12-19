// Phase 12 · Area 10 — useApi hook surfaces errors correctly
//
// Target: src/hooks/useApi.js. After a service rejection the hook must
// expose err.message with loading=false; after success it exposes data.
import { describe, it, expect, vi } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'

import { useApi } from '../hooks/useApi'

describe('useApi (Area 10 — error surfacing + loading flags)', () => {
  it('resolves data and clears loading on success', async () => {
    const serviceFn = vi.fn().mockResolvedValue({ id: 1, name: 'thing' })
    const { result } = renderHook(() => useApi(serviceFn))

    expect(result.current.loading).toBe(false)
    await act(() => result.current.execute({ page: 1 }))

    expect(serviceFn).toHaveBeenCalledWith({ page: 1 })
    expect(result.current.data).toEqual({ id: 1, name: 'thing' })
    expect(result.current.error).toBeNull()
    expect(result.current.loading).toBe(false)
  })

  it('surfaces err.message from the rejection and sets loading=false', async () => {
    const serviceFn = vi.fn().mockRejectedValue(
      Object.assign(new Error('Not found.'), { status: 404 }))
    const { result } = renderHook(() => useApi(serviceFn))

    // Start the (rejected) request and observe the intermediate state.
    let promise
    act(() => {
      promise = result.current.execute()
      // Attach a no-op handler up-front so the environment doesn't flag
      // the rejection as unhandled while waitFor() runs below; the
      // assertion still awaits the same rejection object.
      promise.catch(() => { })
    })
    expect(result.current.loading).toBe(true)

    await waitFor(() => {
      expect(result.current.loading).toBe(false)
    })
    expect(result.current.error).toBe('Not found.')
    expect(result.current.data).toBeNull()
    // execute re-throws after recording the state, so callers can also react.
    await expect(promise).rejects.toThrow('Not found.')
  })

  it('falls back to a generic message for non-Error rejections', async () => {
    const serviceFn = vi.fn().mockRejectedValue('weird failure')
    const { result } = renderHook(() => useApi(serviceFn))

    await act(async () => {
      await result.current.execute().catch(() => { /* re-throw contract */ })
    })

    expect(result.current.error).toBe('An unexpected error occurred')
    expect(result.current.loading).toBe(false)
  })

  it('reset() clears data and error state', async () => {
    const serviceFn = vi.fn().mockResolvedValue({ id: 1 })
    const { result } = renderHook(() => useApi(serviceFn))

    await act(() => result.current.execute())
    expect(result.current.data).toEqual({ id: 1 })

    act(() => result.current.reset())
    expect(result.current.data).toBeNull()
    expect(result.current.error).toBeNull()
    expect(result.current.loading).toBe(false)
  })
})
