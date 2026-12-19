import { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Banknote, Activity, Shield, Clock, RefreshCw } from 'lucide-react'
import { adminService } from '../../services/adminService'
import ActionModal from './ActionModal'

interface WalletDetailData {
  id: number; user: number; user_email: string; user_full_name: string; user_avatar: string | null
  user_joined: string; user_is_buyer: boolean; user_is_seller: boolean
  balance: string; status: string
  admin_credit_fee_percent: string
  locked_at: string | null; frozen_at: string | null; withdrawals_suspended_at: string | null
  recent_transactions: any[]; transactions_count: number
  audit_logs: any[]; audit_logs_count: number
  created_at: string; updated_at: string
}

interface ActionModalState {
  action: string; label: string; isDanger?: boolean; requiresAmount?: boolean
}

interface OtpTransaction {
  id: number
  amount: string
  otp_required: boolean
}

interface WithdrawalOtpResponse {
  wallet: WalletDetailData
  message?: string
}

const STATUS_ACTIONS: Record<string, ActionModalState[]> = {
  active: [
    { action: 'lock', label: 'Lock Wallet', isDanger: true },
    { action: 'freeze', label: 'Freeze Wallet' },
    { action: 'suspend_withdrawals', label: 'Suspend Withdrawals', isDanger: true },
  ],
  locked: [
    { action: 'unlock', label: 'Unlock Wallet' },
  ],
  frozen: [
    { action: 'unfreeze', label: 'Unfreeze Wallet' },
    { action: 'lock', label: 'Lock Wallet', isDanger: true },
  ],
  withdrawals_suspended: [
    { action: 'enable_withdrawals', label: 'Enable Withdrawals' },
  ],
}

const CSS_ACTIONS: Record<string, string> = {
  lock: 'ad-wl-action-lock', unlock: 'ad-wl-action-unlock',
  freeze: 'ad-wl-action-freeze', unfreeze: 'ad-wl-action-unfreeze',
  suspend_withdrawals: 'ad-wl-action-suspend', enable_withdrawals: 'ad-wl-action-enable',
  credit: 'ad-wl-action-credit', debit: 'ad-wl-action-debit',
}

const CREDIT_TX_TYPES = new Set(['deposit', 'escrow_release', 'refund', 'admin_credit', 'contact_fee_credit'])
function txTypeLabel(t: string) { const m: Record<string,string>={deposit:'Deposit',withdrawal:'Withdrawal',escrow_lock:'Escrow Lock',escrow_release:'Escrow Release',refund:'Refund',commission:'Commission',admin_credit:'Admin Credit',admin_debit:'Admin Debit',contact_fee_debit:'Contact Fee',contact_fee_credit:'Contact Fee Received'}; return m[t]??t }
function txAmountSign(tx: any) { return CREDIT_TX_TYPES.has(tx.type) ? '+' : '-' }

function formatDate(d: string) { return new Date(d).toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric', hour:'2-digit', minute:'2-digit' }) }

const nairaFormatter = new Intl.NumberFormat('en-NG', {
  style: 'currency', currency: 'NGN', minimumFractionDigits: 2, maximumFractionDigits: 2,
})
function formatNaira(value: string | number) {
  const n = typeof value === 'number' ? value : parseFloat(value)
  return nairaFormatter.format(Number.isFinite(n) ? n : 0)
}

export default function WalletDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const [wallet, setWallet] = useState<WalletDetailData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionModal, setActionModal] = useState<ActionModalState | null>(null)
  const [otpTx, setOtpTx] = useState<OtpTransaction | null>(null)
  const [otpValue, setOtpValue] = useState('')
  const [otpBusy, setOtpBusy] = useState(false)
  const [otpFeedback, setOtpFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

  const fetchWallet = useCallback(async () => {
    if (!id) return
    setLoading(true); setError('')
    try {
      const data = await adminService.walletDetail(parseInt(id)) as WalletDetailData
      setWallet(data)
      setOtpTx((current) => current
        ? data.recent_transactions.find((tx) => tx.id === current.id && tx.otp_required) || null
        : null)
    } catch (e: any) {
      setError(e.message || 'Failed to load wallet')
    } finally { setLoading(false) }
  }, [id])

  useEffect(() => { fetchWallet() }, [fetchWallet])

  const handleAction = useCallback(async (reason: string, amount?: string, idempotencyKey?: string) => {
    if (!id || !actionModal) return
    const data: any = { reason }
    if (amount) data.amount = amount
    const result = await adminService.walletAction(
      parseInt(id), actionModal.action, data, idempotencyKey,
    ) as WalletDetailData
    setWallet(result)
    setActionModal(null)
  }, [id, actionModal])

  const handleOtpAction = useCallback(async (action: 'finalize' | 'resend') => {
    if (!id || !otpTx || otpBusy) return
    if (action === 'finalize' && !/^\d{4,10}$/.test(otpValue)) {
      setOtpFeedback({ type: 'error', message: 'Enter the 4–10 digit OTP from the business phone.' })
      return
    }
    setOtpBusy(true)
    setOtpFeedback(null)
    try {
      const walletId = parseInt(id)
      const result = (action === 'finalize'
        ? await adminService.withdrawalFinalizeOtp(walletId, otpTx.id, otpValue)
        : await adminService.withdrawalResendOtp(walletId, otpTx.id)) as WithdrawalOtpResponse
      const nextWallet = result.wallet
      setWallet(nextWallet)
      setOtpValue('')
      const updatedTx = nextWallet.recent_transactions.find((tx) => tx.id === otpTx.id)
      if (updatedTx?.otp_required) setOtpTx(updatedTx)
      else setOtpTx(null)
      setOtpFeedback({ type: 'success', message: result.message || 'Withdrawal authorization updated.' })
    } catch (e: any) {
      setOtpFeedback({ type: 'error', message: e.message || 'Could not update withdrawal authorization.' })
    } finally {
      setOtpBusy(false)
    }
  }, [id, otpTx, otpValue, otpBusy])

  const creditActions: ActionModalState[] = [
    { action: 'credit', label: 'Credit Wallet', requiresAmount: true },
    { action: 'debit', label: 'Debit Wallet', isDanger: true, requiresAmount: true },
  ]

  if (loading) return (
    <div className="ad-wl-detail">
      <button className="ad-wl-back-btn" onClick={() => nav('/admin/wallets')}><ArrowLeft size={14} /> Back to Wallets</button>
      <div className="ad-wl-loading"><div className="ad-wl-spinner" /> Loading wallet...</div>
    </div>
  )

  if (error || !wallet) return (
    <div className="ad-wl-detail">
      <button className="ad-wl-back-btn" onClick={() => nav('/admin/wallets')}><ArrowLeft size={14} /> Back to Wallets</button>
      <div className="ad-wl-error">{error || 'Wallet not found'}</div>
    </div>
  )

  const statusActions = STATUS_ACTIONS[wallet.status] || []

  return (
    <div className="ad-wl-detail">
      <button className="ad-wl-back-btn" onClick={() => nav('/admin/wallets')}><ArrowLeft size={14} /> Back to Wallets</button>

      <div className="ad-wl-card" style={{ marginBottom: 20 }}>
        <div className="ad-wl-summary">
          <div className="ad-wl-summary-avatar">
            {wallet.user_avatar ? <img src={wallet.user_avatar} alt="" /> : (wallet.user_full_name || wallet.user_email).charAt(0).toUpperCase()}
          </div>
          <div className="ad-wl-summary-info">
            <h2>{wallet.user_full_name || wallet.user_email}</h2>
            <p>{wallet.user_email} · Joined {formatDate(wallet.user_joined)}</p>
            <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
              {wallet.user_is_buyer && <span style={{ padding:'2px 8px', borderRadius:4, background:'rgba(16,185,129,0.1)', color:'#10b981', fontSize:11, fontWeight:500 }}>Buyer</span>}
              {wallet.user_is_seller && <span style={{ padding:'2px 8px', borderRadius:4, background:'rgba(99,102,241,0.1)', color:'#6366f1', fontSize:11, fontWeight:500 }}>Seller</span>}
            </div>
          </div>
          <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
            <div className="ad-wl-summary-stat-value">{formatNaira(wallet.balance)}</div>
            <div style={{ marginTop: 4 }}>
              <span className={`ad-wl-status-badge ad-wl-status-${wallet.status}`}>
                <span className="ad-wl-status-dot" />{wallet.status.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="ad-wl-detail-actions">
        {statusActions.map((btn) => (
          <button key={btn.action} className={`ad-wl-action-btn ${CSS_ACTIONS[btn.action] || ''}`} onClick={() => setActionModal(btn)}>
            {btn.label}
          </button>
        ))}
        {creditActions.map((btn) => (
          <button key={btn.action} className={`ad-wl-action-btn ${CSS_ACTIONS[btn.action] || ''}`} onClick={() => setActionModal(btn)}>
            {btn.label}
          </button>
        ))}
        <button className="ad-wl-action-btn" style={{ background:'rgba(148,163,184,0.1)', color:'#94a3b8' }} onClick={fetchWallet}>
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      {otpTx && (
        <div className="ad-wl-card ad-wl-otp-panel">
          <div className="ad-wl-card-title"><Shield size={15} /> Withdrawal OTP Authorization</div>
          <p className="ad-wl-otp-copy">
            Withdrawal #{otpTx.id} for {formatNaira(otpTx.amount)} is awaiting authorization.
            Paystack sent the OTP to the registered business phone. Enter it here; the customer cannot complete this step.
          </p>
          <div className="ad-wl-otp-form">
            <label>
              Transfer OTP
              <input
                type="password"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={10}
                value={otpValue}
                onChange={(event) => setOtpValue(event.target.value.replace(/\D/g, ''))}
                placeholder="Enter OTP"
                disabled={otpBusy}
              />
            </label>
            <button className="ad-wl-action-btn ad-wl-action-enable" onClick={() => handleOtpAction('finalize')} disabled={otpBusy}>
              {otpBusy ? 'Working…' : 'Authorize withdrawal'}
            </button>
            <button className="ad-wl-action-btn" onClick={() => handleOtpAction('resend')} disabled={otpBusy}>
              Resend OTP
            </button>
            <button className="ad-wl-action-btn" onClick={() => { setOtpTx(null); setOtpValue(''); setOtpFeedback(null) }} disabled={otpBusy}>
              Close
            </button>
          </div>
        </div>
      )}
      {otpFeedback && <div className={`ad-wl-otp-feedback ad-wl-otp-feedback--${otpFeedback.type}`} role="alert">{otpFeedback.message}</div>}

      <div className="ad-wl-detail-grid">
        <div className="ad-wl-card">
          <div className="ad-wl-card-title"><Activity size={15} /> Status Timeline</div>
          {wallet.audit_logs.length === 0 ? (
            <p style={{ color: '#64748b', fontSize: 13 }}>No audit records yet.</p>
          ) : (
            <ul className="ad-wl-timeline">
              {wallet.audit_logs.map((log: any) => (
                <li key={log.id} className={`ad-wl-timeline-item ${log.action}`}>
                  <div className="ad-wl-timeline-dot" />
                  <div className="ad-wl-timeline-action">
                    {log.action.replace(/_/g, ' ').replace(/\b\w/g, (l: string) => l.toUpperCase())}
                  </div>
                  <div className="ad-wl-timeline-reason">{log.reason}</div>
                  <div className="ad-wl-timeline-meta">
                    by {log.performed_by_name || log.performed_by_email || 'System'} · {formatDate(log.created_at)}
                  </div>
                  {log.previous_balance !== null && (
                    <div className="ad-wl-timeline-balance">
                      Balance: {formatNaira(log.previous_balance)}
                      {' → '}{formatNaira(log.new_balance)}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="ad-wl-card">
          <div className="ad-wl-card-title"><Banknote size={15} /> Recent Transactions</div>
          {wallet.recent_transactions.length === 0 ? (
            <p style={{ color: '#64748b', fontSize: 13 }}>No transactions yet.</p>
          ) : (
            <table className="ad-wl-tx-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Amount</th>
                  <th>Fee</th>
                  <th>Status</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {wallet.recent_transactions.slice(0, 20).map((tx: any) => (
                  <tr key={tx.id}>
                    <td>
                      <span className={`ad-wl-tx-type ad-wl-tx-${tx.type}`}>
                        {txTypeLabel(tx.type)}
                      </span>
                    </td>
                    <td>
                      <span className={`ad-wl-tx-amount ${CREDIT_TX_TYPES.has(tx.type) ? 'positive' : 'negative'}`}>
                        {txAmountSign(tx)}₦{parseFloat(tx.amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </span>
                    </td>
                    <td>{parseFloat(tx.fee || '0') > 0 ? formatNaira(tx.fee) : '—'}</td>
                    <td style={{ color: tx.status === 'completed' ? '#10b981' : tx.status === 'pending' ? '#f97316' : '#ef4444', fontSize: 12 }}>
                      {tx.otp_required ? (
                        <button className="ad-wl-otp-trigger" onClick={() => { setOtpTx(tx); setOtpValue(''); setOtpFeedback(null) }}>
                          Pending · OTP required
                        </button>
                      ) : tx.status.charAt(0).toUpperCase() + tx.status.slice(1)}
                    </td>
                    <td style={{ color: '#64748b', fontSize: 12 }}>{formatDate(tx.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="ad-wl-card">
          <div className="ad-wl-card-title"><Shield size={15} /> Status Details</div>
          <table className="ad-wl-tx-table">
            <tbody>
              <tr><td style={{ color: '#94a3b8' }}>Created</td><td>{formatDate(wallet.created_at)}</td></tr>
              <tr><td style={{ color: '#94a3b8' }}>Last Updated</td><td>{formatDate(wallet.updated_at)}</td></tr>
              {wallet.locked_at && <tr><td style={{ color: '#94a3b8' }}>Locked At</td><td>{formatDate(wallet.locked_at)}</td></tr>}
              {wallet.frozen_at && <tr><td style={{ color: '#94a3b8' }}>Frozen At</td><td>{formatDate(wallet.frozen_at)}</td></tr>}
              {wallet.withdrawals_suspended_at && <tr><td style={{ color: '#94a3b8' }}>Withdrawals Suspended At</td><td>{formatDate(wallet.withdrawals_suspended_at)}</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="ad-wl-card">
          <div className="ad-wl-card-title"><Clock size={15} /> Wallet Info</div>
          <table className="ad-wl-tx-table">
            <tbody>
              <tr><td style={{ color: '#94a3b8' }}>Wallet ID</td><td style={{ fontFamily: "'SF Mono','Cascadia Code',monospace" }}>#{wallet.id}</td></tr>
              <tr><td style={{ color: '#94a3b8' }}>User ID</td><td style={{ fontFamily: "'SF Mono','Cascadia Code',monospace" }}>#{wallet.user}</td></tr>
              <tr><td style={{ color: '#94a3b8' }}>Email</td><td>{wallet.user_email}</td></tr>
              <tr><td style={{ color: '#94a3b8' }}>Transactions</td><td>{wallet.transactions_count}</td></tr>
              <tr><td style={{ color: '#94a3b8' }}>Audit Records</td><td>{wallet.audit_logs_count}</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      {actionModal && (
        <ActionModal
          action={actionModal.action}
          label={actionModal.label}
          currentBalance={wallet.balance}
          isDanger={actionModal.isDanger === true}
          requiresAmount={actionModal.requiresAmount === true}
          creditFeePercent={wallet.admin_credit_fee_percent}
          onSubmit={handleAction}
          onClose={() => setActionModal(null)}
        />
      )}
    </div>
  )
}
