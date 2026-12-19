import { Eye, Settings, UserX, UserCheck } from 'lucide-react'

interface StaffRow {
  id: number
  user_id: number
  user_email: string
  user_name: string
  user_avatar: string | null
  role: string
  role_label: string
  department: string
  performance_score: number
  activity_count: number
  is_active: boolean
  assigned_at: string
  last_activity_at: string | null
}

interface Props {
  staff: StaffRow[]
  onView: (s: StaffRow) => void
  onEdit: (s: StaffRow) => void
  onToggleActive: (s: StaffRow) => void
}

const ROLE_CLASS: Record<string, string> = {
  chief: 'as-role-chief',
  staff: 'as-role-staff',
}

function fmtDate(d: string | null) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export default function StaffTable({ staff, onView, onEdit, onToggleActive }: Props) {
  if (staff.length === 0) return (
    <div className="as-table-wrap">
      <div className="as-table-card">
        <div className="as-empty">No staff members match the current filters.</div>
      </div>
    </div>
  )

  return (
    <div className="as-table-wrap">
      <div className="as-table-card">
        <table className="as-table">
          <thead>
            <tr>
              <th>Staff</th>
              <th>Role</th>
              <th>Department</th>
              <th>Performance</th>
              <th>Activity</th>
              <th>Role Access</th>
              <th>Status</th>
              <th>Last Active</th>
              <th style={{ width: 160 }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {staff.map((s) => (
              <tr key={s.id}>
                <td>
                  <div className="as-user-cell">
                    <div className="as-user-avatar">
                      {s.user_avatar ? <img src={s.user_avatar} alt="" /> : (s.user_name || s.user_email).charAt(0).toUpperCase()}
                    </div>
                    <div className="as-user-info">
                      <span className="as-user-name">{s.user_name || s.user_email}</span>
                      <span className="as-user-email">{s.user_email}</span>
                    </div>
                  </div>
                </td>
                <td>
                  <span className={`as-badge ${ROLE_CLASS[s.role] || ''}`}>
                    <span className="as-dot" />{s.role_label}
                  </span>
                </td>
                <td style={{ color: '#94a3b8', fontSize: 12 }}>{s.department || '—'}</td>
                <td style={{ fontFamily: "'SF Mono','Cascadia Code',monospace" }}>{s.performance_score}</td>
                <td style={{ fontFamily: "'SF Mono','Cascadia Code',monospace", color: '#94a3b8' }}>{s.activity_count}</td>
                <td style={{ color: '#94a3b8', fontSize: 12 }}>
                  {s.role === 'chief' ? 'All admin operations' : s.role === 'staff' ? 'Client-side operations' : 'Disabled legacy role'}
                </td>
                <td>
                  <span className={`as-badge ${s.is_active ? 'as-status-active' : 'as-status-inactive'}`}>
                    <span className="as-dot" />{s.is_active ? 'Active' : 'Inactive'}
                  </span>
                </td>
                <td style={{ color: '#64748b', fontSize: 11 }}>{fmtDate(s.last_activity_at)}</td>
                <td>
                  <div className="as-actions">
                    <button className="as-action-btn" onClick={() => onView(s)} title="View details"><Eye size={12} /> View</button>
                    <button className="as-action-btn" onClick={() => onEdit(s)} title="Edit staff"><Settings size={12} /> Edit</button>
                    <button className={`as-action-btn ${s.is_active ? 'as-action-btn--disable' : 'as-action-btn--enable'}`} onClick={() => onToggleActive(s)} title={s.is_active ? 'Disable' : 'Enable'}>
                      {s.is_active ? <UserX size={12} /> : <UserCheck size={12} />}
                      {s.is_active ? 'Disable' : 'Enable'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
