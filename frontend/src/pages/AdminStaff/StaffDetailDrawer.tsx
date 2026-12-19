import { useEffect } from 'react'
import { X, Shield, Activity, Clock, Settings } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'

interface ActivityLog {
  id: number
  action: string
  resource_type: string
  resource_id: number | null
  description: string
  performed_by_email: string | null
  created_at: string
}

interface StaffDetail {
  id: number
  user_id: number
  user_email: string
  user_name: string
  user_avatar: string | null
  user_is_active: boolean
  user_account_status: string
  user_joined: string
  role: string
  role_label: string
  department: string
  performance_score: number
  activity_count: number
  is_active: boolean
  assigned_by_name: string | null
  assigned_at: string
  last_activity_at: string | null
  activity_logs: ActivityLog[]
}

interface Props {
  staff: StaffDetail | null
  onClose: () => void
  onEdit: (id: number) => void
  onToggleActive: (id: number) => void
}

const ROLE_COLORS: Record<string, string> = {
  chief: '#ef4444',
  staff: '#3b82f6',
}

function fmtDate(d: string | null) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export default function StaffDetailDrawer({ staff, onClose, onEdit, onToggleActive }: Props) {
  useEffect(() => {
    if (!staff) return
    const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [staff, onClose])

  return (
    <AnimatePresence>
      {staff && (
        <>
          <motion.div className="as-drawer-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div className="as-drawer" initial={{ x: 520 }} animate={{ x: 0 }} exit={{ x: 520 }} transition={{ type: 'spring', damping: 28, stiffness: 300 }}>
            <div className="as-drawer-header">
              <h2>{staff.user_name || staff.user_email}</h2>
              <button className="as-drawer-close" onClick={onClose}><X size={18} /></button>
            </div>
            <div className="as-drawer-body">
              <div className="as-drawer-section">
                <div className="as-drawer-section-title">Staff Info</div>
                <div className="as-drawer-info-row">
                  <span className="as-drawer-info-label">Email</span>
                  <span className="as-drawer-info-value">{staff.user_email}</span>
                </div>
                <div className="as-drawer-info-row">
                  <span className="as-drawer-info-label">Role</span>
                  <span className="as-drawer-info-value" style={{ color: ROLE_COLORS[staff.role] || '#94a3b8' }}>{staff.role_label}</span>
                </div>
                <div className="as-drawer-info-row">
                  <span className="as-drawer-info-label">Department</span>
                  <span className="as-drawer-info-value">{staff.department || '—'}</span>
                </div>
                <div className="as-drawer-info-row">
                  <span className="as-drawer-info-label">Account Status</span>
                  <span className="as-drawer-info-value" style={{ textTransform: 'capitalize' }}>{staff.user_account_status}</span>
                </div>
                <div className="as-drawer-info-row">
                  <span className="as-drawer-info-label">Staff Active</span>
                  <span className="as-drawer-info-value" style={{ color: staff.is_active ? '#10b981' : '#ef4444' }}>{staff.is_active ? 'Yes' : 'No'}</span>
                </div>
                <div className="as-drawer-info-row">
                  <span className="as-drawer-info-label">Assigned By</span>
                  <span className="as-drawer-info-value">{staff.assigned_by_name || 'System'}</span>
                </div>
                <div className="as-drawer-info-row">
                  <span className="as-drawer-info-label">Joined</span>
                  <span className="as-drawer-info-value">{fmtDate(staff.user_joined)}</span>
                </div>
                <div className="as-drawer-info-row">
                  <span className="as-drawer-info-label">Assigned At</span>
                  <span className="as-drawer-info-value">{fmtDate(staff.assigned_at)}</span>
                </div>
              </div>

              <div className="as-drawer-section">
                <div className="as-drawer-section-title"><Activity size={12} /> Performance & Activity</div>
                <div className="as-drawer-info-row">
                  <span className="as-drawer-info-label">Performance Score</span>
                  <span className="as-drawer-info-value">{staff.performance_score}</span>
                </div>
                <div className="as-drawer-info-row">
                  <span className="as-drawer-info-label">Activity Count</span>
                  <span className="as-drawer-info-value">{staff.activity_count}</span>
                </div>
                <div className="as-drawer-info-row">
                  <span className="as-drawer-info-label">Last Active</span>
                  <span className="as-drawer-info-value">{fmtDate(staff.last_activity_at)}</span>
                </div>
              </div>

              <div className="as-drawer-section">
                <div className="as-drawer-section-title"><Shield size={12} /> Role Access</div>
                <div style={{ color: '#94a3b8', fontSize: 13 }}>
                  {staff.role === 'chief'
                    ? 'Full access to administrative operations, including staff management.'
                    : staff.role === 'staff'
                      ? 'Client-side operations only. Finance, escrow, risk, and staff management are restricted.'
                      : 'This legacy role is disabled. Assign Chief or Staff to restore access.'}
                </div>
              </div>

              <div className="as-drawer-section">
                <div className="as-drawer-section-title"><Clock size={12} /> Recent Activity</div>
                {staff.activity_logs.length === 0 ? (
                  <div style={{ color: '#64748b', fontSize: 13 }}>No activity logged yet.</div>
                ) : (
                  staff.activity_logs.slice(0, 10).map((log) => (
                    <div key={log.id} className="as-drawer-item">
                      <div className="as-drawer-item-title">{log.action.replace(/_/g, ' ')}</div>
                      {log.description && <div className="as-drawer-item-meta">{log.description}</div>}
                      <div className="as-drawer-item-meta">
                        {log.performed_by_email ? `by ${log.performed_by_email}` : 'System'} · {fmtDate(log.created_at)}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div className="as-drawer-footer">
              <button className="as-action-btn" onClick={() => { onClose(); onEdit(staff.id) }}><Settings size={13} /> Edit</button>
              <button className={`as-action-btn ${staff.is_active ? 'as-action-btn--disable' : 'as-action-btn--enable'}`} onClick={() => { onClose(); onToggleActive(staff.id) }}>
                {staff.is_active ? 'Disable' : 'Enable'}
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}
