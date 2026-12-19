// useReasonPrompt — hook pairing the ReasonModal view with the
// pending-action state. Move here (not ReasonModal.tsx) so the modal
// file only exports a component and fast refresh keeps working.
import { useState, useCallback } from 'react'
import ReasonModal from './ReasonModal'

export interface ReasonRequest {
  title: string
  description?: string
  /** Actions whose backend requires a non-empty reason (400 without). */
  requireReason?: boolean
  confirmLabel?: string
  danger?: boolean
  onConfirm: (reason: string) => void
}

export function useReasonPrompt() {
  const [request, setRequest] = useState<ReasonRequest | null>(null)
  const ask = useCallback(
    (
      request: Omit<ReasonRequest, 'onConfirm'> & Partial<ReasonRequest>,
      onConfirm: (reason: string) => void,
    ) => {
      setRequest({ ...request, onConfirm })
    },
    [],
  )
  const view = request ? (
    <ReasonModal
      request={request}
      onClose={() => setRequest(null)}
      onSubmit={(reason) => {
        const pending = request
        setRequest(null)
        pending.onConfirm(reason)
      }}
    />
  ) : null
  return { ask, view }
}
