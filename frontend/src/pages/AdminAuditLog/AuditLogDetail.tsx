import { useEffect } from 'react'
import { X, Activity, Shield, Globe, Monitor, Clock } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import type { AuditLogEntry } from './index'

interface Props {
  log: AuditLogEntry
  onClose: () => void
}

const GROUP_CLASS: Record<string, string> = {
  wallet: 'aa-group-wallet', escrow: 'aa-group-escrow',
  user: 'aa-group-user', staff: 'aa-group-staff',
  moderation: 'aa-group-moderation',
}

const STATUS_CLASS: Record<string, string> = {
  success: 'aa-status-success', failure: 'aa-status-failure',
  pending: 'aa-status-pending',
}

function fmtDateTime(d: string) {
  return new Date(d).toLocaleString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
}

export default function AuditLogDetail({ log, onClose }: Props) {
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])

  return (
    <AnimatePresence>
      <motion.div className="aa-drawer-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.div className="aa-drawer" initial={{ x: 520 }} animate={{ x: 0 }} exit={{ x: 520 }} transition={{ type: 'spring', damping: 28, stiffness: 300 }}>
        <div className="aa-drawer-header">
          <h2><span style={{ fontFamily: "'SF Mono','Cascadia Code',monospace", color: '#64748b' }}>#{log.id}</span> Audit Entry</h2>
          <button className="aa-drawer-close" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="aa-drawer-body">
          <div className="aa-drawer-section">
            <div className="aa-drawer-section-title"><Activity size={12} /> Action</div>
            <div className="aa-drawer-info-row">
              <span className="aa-drawer-info-label">Group</span>
              <span><span className={`aa-group-badge ${GROUP_CLASS[log.action_group] || ''}`}>{log.action_group}</span></span>
            </div>
            <div className="aa-drawer-info-row">
              <span className="aa-drawer-info-label">Action</span>
              <span className="aa-drawer-info-value" style={{ textTransform: 'capitalize' }}>{log.action.replace(/_/g, ' ')}</span>
            </div>
            <div className="aa-drawer-info-row">
              <span className="aa-drawer-info-label">Description</span>
              <span className="aa-drawer-info-value">{log.description || '—'}</span>
            </div>
            <div className="aa-drawer-info-row">
              <span className="aa-drawer-info-label">Status</span>
              <span><span className={`aa-status-badge ${STATUS_CLASS[log.status] || ''}`}>{log.status}</span></span>
            </div>
          </div>

          <div className="aa-drawer-section">
            <div className="aa-drawer-section-title"><Shield size={12} /> Actor & Target</div>
            <div className="aa-drawer-info-row">
              <span className="aa-drawer-info-label">Actor</span>
              <span className="aa-drawer-info-value">{log.actor_name}</span>
            </div>
            <div className="aa-drawer-info-row">
              <span className="aa-drawer-info-label">Actor Email</span>
              <span className="aa-drawer-info-value">{log.actor_email || '—'}</span>
            </div>
            <div className="aa-drawer-info-row">
              <span className="aa-drawer-info-label">Target User</span>
              <span className="aa-drawer-info-value">{log.target_name}</span>
            </div>
            <div className="aa-drawer-info-row">
              <span className="aa-drawer-info-label">Target Email</span>
              <span className="aa-drawer-info-value">{log.target_email || '—'}</span>
            </div>
          </div>

          <div className="aa-drawer-section">
            <div className="aa-drawer-section-title"><Globe size={12} /> Resource</div>
            <div className="aa-drawer-info-row">
              <span className="aa-drawer-info-label">Resource Type</span>
              <span className="aa-drawer-info-value">{log.resource_type || '—'}</span>
            </div>
            <div className="aa-drawer-info-row">
              <span className="aa-drawer-info-label">Resource ID</span>
              <span className="aa-drawer-info-value aa-cell-mono">{log.resource_id ?? '—'}</span>
            </div>
            <div className="aa-drawer-info-row">
              <span className="aa-drawer-info-label">Reference</span>
              <span className="aa-drawer-info-value">{log.resource_ref || '—'}</span>
            </div>
          </div>

          <div className="aa-drawer-section">
            <div className="aa-drawer-section-title"><Monitor size={12} /> Request Metadata</div>
            <div className="aa-drawer-info-row">
              <span className="aa-drawer-info-label">IP Address</span>
              <span className="aa-drawer-info-value aa-cell-mono">{log.ip_address || '—'}</span>
            </div>
            <div className="aa-drawer-info-row">
              <span className="aa-drawer-info-label">User Agent</span>
              <span className="aa-drawer-info-value" style={{ fontSize: 11 }}>{log.user_agent || '—'}</span>
            </div>
          </div>

          <div className="aa-drawer-section">
            <div className="aa-drawer-section-title"><Clock size={12} /> Timestamp</div>
            <div className="aa-drawer-info-row">
              <span className="aa-drawer-info-label">Created At</span>
              <span className="aa-drawer-info-value">{fmtDateTime(log.created_at)}</span>
            </div>
          </div>

          {Object.keys(log.details).length > 0 && (
            <div className="aa-drawer-section">
              <div className="aa-drawer-section-title"><Activity size={12} /> Details (JSON)</div>
              <pre style={{ fontSize: 11, color: '#94a3b8', background: '#0f172a', padding: 12, borderRadius: 8, overflowX: 'auto', margin: 0 }}>
                {JSON.stringify(log.details, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </motion.div>
    </AnimatePresence>
  )
}
