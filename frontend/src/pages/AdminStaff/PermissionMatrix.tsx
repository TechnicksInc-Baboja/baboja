const ROLE_LABELS: Record<string, string> = {
  chief: 'Chief',
  staff: 'Staff',
}

const PERMISSION_MATRIX: Record<string, string[]> = {
  view_dashboard: ['chief', 'staff'],
  view_users: ['chief', 'staff'],
  manage_users: ['chief', 'staff'],
  view_wallets: ['chief'],
  manage_wallets: ['chief'],
  view_escrows: ['chief'],
  manage_escrows: ['chief'],
  view_disputes: ['chief', 'staff'],
  manage_disputes: ['chief', 'staff'],
  view_demands: ['chief', 'staff'],
  manage_demands: ['chief', 'staff'],
  view_offers: ['chief', 'staff'],
  manage_offers: ['chief', 'staff'],
  view_risk: ['chief'],
  manage_risk: ['chief'],
  manage_staff: ['chief'],
  view_reports: ['chief', 'staff'],
  view_activity_logs: ['chief', 'staff'],
  user_actions: ['chief', 'staff'],
  view_transactions: ['chief', 'staff'],
  moderate_content: ['chief', 'staff'],
  view_calls: ['chief', 'staff'],
  manage_call_restrictions: ['chief'],
  manage_discovery: ['chief'],
}

const GROUP_LABELS: Record<string, string> = {
  general: 'General', users: 'Users', wallets: 'Wallets', escrows: 'Escrows',
  disputes: 'Disputes', demands: 'Demands', offers: 'Offers', risk: 'Risk',
  staff: 'Staff', reports: 'Reports', audit: 'Audit', transactions: 'Transactions',
}

const PERMISSION_GROUPS: Record<string, [string, string][]> = {
  general: [['view_dashboard', 'View Dashboard']],
  users: [['view_users', 'View Users'], ['manage_users', 'Manage Users'], ['user_actions', 'User Actions']],
  wallets: [['view_wallets', 'View Wallets'], ['manage_wallets', 'Manage Wallets']],
  escrows: [['view_escrows', 'View Escrows'], ['manage_escrows', 'Manage Escrows']],
  disputes: [['view_disputes', 'View Disputes'], ['manage_disputes', 'Manage Disputes']],
  demands: [['view_demands', 'View Demands'], ['manage_demands', 'Manage Demands']],
  offers: [['view_offers', 'View Offers'], ['manage_offers', 'Manage Offers']],
  risk: [['view_risk', 'View Risk'], ['manage_risk', 'Manage Risk']],
  staff: [['manage_staff', 'Manage Staff']],
  reports: [['view_reports', 'View Reports']],
  audit: [['view_activity_logs', 'View Activity Logs']],
  transactions: [['view_transactions', 'View Transactions']],
}

const ROLES = ['chief', 'staff'] as const

interface Props {
  onClose: () => void
}

export default function PermissionMatrix({ onClose }: Props) {
  return (
    <div className="as-modal-overlay" onClick={onClose}>
      <div className="as-modal" onClick={(e) => e.stopPropagation()} style={{ width: 900, maxWidth: '95vw' }}>
        <h2>Role Access</h2>
        <p>Chief has full administrative access. Staff can handle client-side operations; finance, escrow, risk, and staff management are restricted.</p>

        <div style={{ overflowX: 'auto' }}>
          <table className="as-table" style={{ minWidth: 700 }}>
            <thead>
              <tr>
                <th style={{ position: 'sticky', left: 0, background: '#0f172a', zIndex: 1 }}>Permission</th>
                {ROLES.map((r) => <th key={r} style={{ textAlign: 'center', fontSize: 10 }}>{(ROLE_LABELS[r] ?? r).replace(/\s/g, '\n')}</th>)}
              </tr>
            </thead>
            <tbody>
              {Object.entries(PERMISSION_GROUPS).map(([group, perms]) => (
                <>
                  <tr key={group} style={{ background: '#0f172a' }}>
                    <td colSpan={3} style={{ fontSize: 11, fontWeight: 600, color: '#e2e8f0', textTransform: 'uppercase', letterSpacing: '0.3px', padding: '8px 14px' }}>
                      {GROUP_LABELS[group] || group}
                    </td>
                  </tr>
                  {perms.map(([codename, label]) => (
                    <tr key={codename}>
                      <td style={{ fontSize: 12, color: '#cbd5e1' }}>{label}</td>
                      {ROLES.map((r) => (
                        <td key={r} style={{ textAlign: 'center' }}>
                          {(PERMISSION_MATRIX[codename] || []).includes(r) ? (
                            <span style={{ color: '#10b981', fontSize: 16 }}>✓</span>
                          ) : (
                            <span style={{ color: '#334155', fontSize: 14 }}>—</span>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </>
              ))}
            </tbody>
          </table>
        </div>

        <div className="as-modal-actions" style={{ marginTop: 20 }}>
          <button className="as-modal-btn as-modal-btn-cancel" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  )
}
