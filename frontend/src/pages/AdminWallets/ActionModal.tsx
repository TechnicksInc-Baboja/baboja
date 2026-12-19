import { useRef, useState } from 'react'
import { Lock, Unlock, Snowflake, Thermometer, Ban, CheckCircle, Plus, Minus } from 'lucide-react'

interface ActionModalProps {
  action: string
  label: string
  currentBalance: string
  isDanger: boolean
  requiresAmount: boolean
  creditFeePercent?: string
  onSubmit: (reason: string, amount?: string, idempotencyKey?: string) => Promise<void>
  onClose: () => void
}

const ACTION_ICONS: Record<string, any> = {
  lock: Lock, unlock: Unlock, freeze: Snowflake, unfreeze: Thermometer,
  suspend_withdrawals: Ban, enable_withdrawals: CheckCircle, credit: Plus, debit: Minus,
}

const nairaFormatter = new Intl.NumberFormat('en-NG', {
  style: 'currency', currency: 'NGN', minimumFractionDigits: 2, maximumFractionDigits: 2,
})

function formatNaira(value: number) {
  return nairaFormatter.format(value)
}

/* Money is compared in minor units so 0.1 + 0.2 style float drift can never
   let a debit exceed the real balance. */
function toMinorUnits(value: string): number | null {
  const trimmed = (value || '').trim()
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null
  return Math.round(parseFloat(trimmed) * 100)
}

export default function ActionModal({ action, label, currentBalance, isDanger, requiresAmount, creditFeePercent, onSubmit, onClose }: ActionModalProps) {
  const [reason, setReason] = useState('')
  const [amount, setAmount] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const submittedRequest = useRef<{ fingerprint: string; key: string } | null>(null)
  const Icon = ACTION_ICONS[action]

  const balanceMinor = toMinorUnits(currentBalance) ?? 0
  const amountMinor = toMinorUnits(amount)
  const feePercent = Number(creditFeePercent ?? 0)
  const creditFeeMinor = action === 'credit' && amountMinor !== null && Number.isFinite(feePercent)
    ? Math.round(amountMinor * feePercent / 100)
    : 0
  const netCreditMinor = amountMinor !== null ? amountMinor - creditFeeMinor : null

  const handleSubmit = async () => {
    if (!reason || reason.length < 10) { setError('Reason must be at least 10 characters.'); return }
    if (requiresAmount) {
      if (amountMinor === null || amountMinor <= 0) { setError('Enter a valid amount with up to 2 decimal places.'); return }
      if (action === 'credit' && (netCreditMinor === null || netCreditMinor <= 0)) {
        setError('The fee must be less than the credit amount.')
        return
      }
      if (action === 'debit' && amountMinor > balanceMinor) {
        setError(`Insufficient balance. Current: ${formatNaira(balanceMinor / 100)}`)
        return
      }
    }
    setSubmitting(true); setError('')
    try {
      const requestAmount = requiresAmount ? amount : undefined
      let idempotencyKey: string | undefined
      if (action === 'credit' || action === 'debit') {
        const fingerprint = JSON.stringify([action, reason, requestAmount])
        if (submittedRequest.current?.fingerprint !== fingerprint) {
          submittedRequest.current = { fingerprint, key: crypto.randomUUID() }
        }
        idempotencyKey = submittedRequest.current.key
      }
      await onSubmit(reason, requestAmount, idempotencyKey)
    }
    catch (e: any) { setError(e.message || 'Action failed.'); setSubmitting(false) }
  }

  const resultingMinor = requiresAmount && amountMinor !== null && amountMinor > 0
    ? (action === 'credit' ? balanceMinor + (netCreditMinor ?? 0) : balanceMinor - amountMinor)
    : null

  return (
    <div className="ad-wl-modal-overlay">
      <div className="ad-wl-modal">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
          {Icon && <Icon size={20} color={isDanger ? '#ef4444' : '#06b6d4'} />}
          <h2>{label}</h2>
        </div>
        <p>Current balance: <strong>{formatNaira(balanceMinor / 100)}</strong></p>

        {error && <div className="ad-wl-modal-error">{error}</div>}

        {requiresAmount && (
          <>
            <label className="ad-wl-modal-label">Amount (₦)</label>
            <input
              className="ad-wl-modal-input"
              type="number" step="0.01" min="0.01"
              placeholder="0.00"
              value={amount} onChange={(e) => setAmount(e.target.value)}
              disabled={submitting}
            />
            {resultingMinor !== null && (
              <div className="ad-wl-modal-preview">
                {action === 'credit' ? (
                  <>
                    <div>Fee ({feePercent.toFixed(2)}%): <strong>{formatNaira(creditFeeMinor / 100)}</strong></div>
                    <div>Recipient receives: <strong>{formatNaira((netCreditMinor ?? 0) / 100)}</strong></div>
                    <div>Platform wallet debit: <strong>{formatNaira((amountMinor ?? 0) / 100)}</strong></div>
                    <div>Recipient resulting balance: <strong>{formatNaira(resultingMinor / 100)}</strong></div>
                  </>
                ) : (
                  <>Resulting balance: <strong>{formatNaira(resultingMinor / 100)}</strong></>
                )}
              </div>
            )}
          </>
        )}

        <label className="ad-wl-modal-label">Reason</label>
        <textarea
          className="ad-wl-modal-textarea"
          placeholder="Explain why this action is being taken..."
          value={reason} onChange={(e) => setReason(e.target.value)}
          disabled={submitting}
        />

        <div className="ad-wl-modal-actions">
          <button className="ad-wl-modal-btn ad-wl-modal-btn-cancel" onClick={onClose} disabled={submitting}>Cancel</button>
          <button className={`ad-wl-modal-btn ${isDanger ? 'ad-wl-modal-btn-danger' : 'ad-wl-modal-btn-confirm'}`} onClick={handleSubmit} disabled={submitting}>
            {submitting ? 'Processing...' : `Confirm ${label}`}
          </button>
        </div>
      </div>
    </div>
  )
}
