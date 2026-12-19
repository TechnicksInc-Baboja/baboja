import { useEffect } from 'react'
import { X, CheckCircle, AlertTriangle, UserX, RotateCcw } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'

interface WalletInfo {
  balance: string
  transactions: Array<{
    id: number
    type: string
    amount: string
    description: string
    created_at: string
  }>
}

interface UserDetail {
  id: number
  email: string
  full_name: string
  first_name: string
  last_name: string
  role: string
  is_staff: boolean
  account_status: string
  verification_status: string | null
  wallet: WalletInfo
  active_demands: Array<{
    id: number
    title: string
    budget: string
    status: string
    created_at: string
  }>
  active_offers: Array<{
    id: number
    buyer_request_title: string
    offered_price: string
    status: string
    created_at: string
  }>
  escrow_activity: Array<{
    id: number
    order_id: number
    amount: string
    status: string
    created_at: string
  }>
  transaction_history: Array<{
    id: number
    type: string
    amount: string
    description: string
    created_at: string
  }>
  date_joined: string
  last_login: string | null
  status_changed_at: string | null
}

export default function ProfileDrawer({
  user,
  onClose,
  onVerify,
  onSuspend,
  onBan,
  onReactivate,
}: {
  user: UserDetail | null
  onClose: () => void
  onVerify: (id: number) => void
  onSuspend: (id: number) => void
  onBan: (id: number) => void
  onReactivate: (id: number) => void
}) {
  useEffect(() => {
    if (!user) return
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [user, onClose])

  const fmtDate = (d: string | null) => {
    if (!d) return '—'
    return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  }

  const fmtNgn = (s: string) => {
    const n = parseFloat(s)
    return '₦' + n.toLocaleString('en-US', { minimumFractionDigits: 2 })
  }

  return (
    <AnimatePresence>
      {user && (
        <>
          <motion.div
            className="ad-um-drawer-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            className="ad-um-drawer"
            initial={{ x: 520 }}
            animate={{ x: 0 }}
            exit={{ x: 520 }}
            transition={{ type: 'spring', damping: 28, stiffness: 300 }}
          >
            <div className="ad-um-drawer-header">
              <h2>{user.full_name || user.email}</h2>
              <button className="ad-um-drawer-close" onClick={onClose}>
                <X size={18} />
              </button>
            </div>

            <div className="ad-um-drawer-body">
              {/* User Info */}
              <div className="ad-um-drawer-section">
                <div className="ad-um-drawer-section-title">User Info</div>
                <div className="ad-um-drawer-info-row">
                  <span className="ad-um-drawer-info-label">Email</span>
                  <span className="ad-um-drawer-info-value">{user.email}</span>
                </div>
                <div className="ad-um-drawer-info-row">
                  <span className="ad-um-drawer-info-label">Role</span>
                  <span className="ad-um-drawer-info-value">
                    {user.is_staff ? 'Staff' : user.role === 'seller' ? 'Seller' : 'Buyer'}
                  </span>
                </div>
                <div className="ad-um-drawer-info-row">
                  <span className="ad-um-drawer-info-label">Status</span>
                  <span className="ad-um-drawer-info-value" style={{ textTransform: 'capitalize' }}>
                    {user.account_status}
                  </span>
                </div>
                {user.verification_status && (
                  <div className="ad-um-drawer-info-row">
                    <span className="ad-um-drawer-info-label">Verification</span>
                    <span className="ad-um-drawer-info-value" style={{ textTransform: 'capitalize' }}>
                      {user.verification_status}
                    </span>
                  </div>
                )}
                <div className="ad-um-drawer-info-row">
                  <span className="ad-um-drawer-info-label">Joined</span>
                  <span className="ad-um-drawer-info-value">{fmtDate(user.date_joined)}</span>
                </div>
                <div className="ad-um-drawer-info-row">
                  <span className="ad-um-drawer-info-label">Last Login</span>
                  <span className="ad-um-drawer-info-value">{fmtDate(user.last_login)}</span>
                </div>
              </div>

              {/* Wallet */}
              <div className="ad-um-drawer-section">
                <div className="ad-um-drawer-section-title">Wallet</div>
                <div className="ad-um-drawer-info-row">
                  <span className="ad-um-drawer-info-label">Balance</span>
                  <span className="ad-um-drawer-info-value" style={{ fontFamily: 'monospace', fontSize: 16 }}>
                    {fmtNgn(user.wallet.balance)}
                  </span>
                </div>
                {user.wallet.transactions.length > 0 && (
                  <>
                    <div style={{ fontSize: 11, color: '#9ca3af', margin: '10px 0 6px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.3px' }}>
                      Recent Transactions
                    </div>
                    {user.wallet.transactions.slice(0, 5).map((txn) => (
                      <div key={txn.id} className="ad-um-drawer-item">
                        <div className="ad-um-drawer-item-title" style={{ textTransform: 'capitalize' }}>
                          {txn.type} &middot; {fmtNgn(txn.amount)}
                        </div>
                        <div className="ad-um-drawer-item-meta">{txn.description || fmtDate(txn.created_at)}</div>
                      </div>
                    ))}
                  </>
                )}
              </div>

              {/* Active Demands */}
              <div className="ad-um-drawer-section">
                <div className="ad-um-drawer-section-title">Active Demands ({user.active_demands.length})</div>
                {user.active_demands.length === 0 ? (
                  <div style={{ fontSize: 13, color: '#9ca3af' }}>No active demands</div>
                ) : (
                  user.active_demands.map((d) => (
                    <div key={d.id} className="ad-um-drawer-item">
                      <div className="ad-um-drawer-item-title">{d.title}</div>
                      <div className="ad-um-drawer-item-meta">{fmtNgn(d.budget)} &middot; {fmtDate(d.created_at)}</div>
                    </div>
                  ))
                )}
              </div>

              {/* Active Offers */}
              <div className="ad-um-drawer-section">
                <div className="ad-um-drawer-section-title">Active Offers ({user.active_offers.length})</div>
                {user.active_offers.length === 0 ? (
                  <div style={{ fontSize: 13, color: '#9ca3af' }}>No active offers</div>
                ) : (
                  user.active_offers.map((o) => (
                    <div key={o.id} className="ad-um-drawer-item">
                      <div className="ad-um-drawer-item-title">{o.buyer_request_title}</div>
                      <div className="ad-um-drawer-item-meta">{fmtNgn(o.offered_price)} &middot; {o.status} &middot; {fmtDate(o.created_at)}</div>
                    </div>
                  ))
                )}
              </div>

              {/* Escrow Activity */}
              <div className="ad-um-drawer-section">
                <div className="ad-um-drawer-section-title">Escrow Activity ({user.escrow_activity.length})</div>
                {user.escrow_activity.length === 0 ? (
                  <div style={{ fontSize: 13, color: '#9ca3af' }}>No escrow activity</div>
                ) : (
                  user.escrow_activity.map((e) => (
                    <div key={e.id} className="ad-um-drawer-item">
                      <div className="ad-um-drawer-item-title">Order #{e.order_id}</div>
                      <div className="ad-um-drawer-item-meta">{fmtNgn(e.amount)} &middot; {e.status} &middot; {fmtDate(e.created_at)}</div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Footer Actions */}
            <div className="ad-um-drawer-footer">
              {user.role === 'seller' && user.verification_status === 'pending' && (
                <button className="ad-um-action-btn ad-um-action-btn--verify" onClick={() => onVerify(user.id)}>
                  <CheckCircle size={14} /> Verify Seller
                </button>
              )}
              {user.account_status === 'active' && (
                <>
                  <button className="ad-um-action-btn ad-um-action-btn--suspend" onClick={() => onSuspend(user.id)}>
                    <AlertTriangle size={14} /> Suspend
                  </button>
                  <button className="ad-um-action-btn ad-um-action-btn--ban" onClick={() => onBan(user.id)}>
                    <UserX size={14} /> Ban
                  </button>
                </>
              )}
              {user.account_status !== 'active' && (
                <button className="ad-um-action-btn ad-um-action-btn--reactivate" onClick={() => onReactivate(user.id)}>
                  <RotateCcw size={14} /> Reactivate
                </button>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}
