import { useState, useEffect } from 'react'
import { X } from 'lucide-react'

interface FormData {
  user_id: number | null
  role: string
  department: string
}

interface Props {
  mode: 'create' | 'edit'
  initial?: FormData | null
  users: Array<{ id: number; email: string; full_name: string }>
  onSubmit: (data: FormData) => Promise<void>
  onClose: () => void
}

const ROLES = [
  { value: 'chief', label: 'Chief' },
  { value: 'staff', label: 'Staff' },
]

export default function StaffFormModal({ mode, initial, users, onSubmit, onClose }: Props) {
  const [form, setForm] = useState<FormData>(initial || { user_id: null, role: '', department: '' })
  const [search, setSearch] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (initial) setForm(initial)
  }, [initial])

  const filteredUsers = users.filter((u) =>
    u.email.toLowerCase().includes(search.toLowerCase()) ||
    u.full_name.toLowerCase().includes(search.toLowerCase())
  )

  const handleSubmit = async () => {
    setError('')
    if (mode === 'create' && !form.user_id) { setError('Please select a user.'); return }
    if (!form.role) { setError('Please select a role.'); return }
    setSubmitting(true)
    try {
      await onSubmit(form)
    } catch (e: any) {
      setError(e.message || 'Failed to save staff member.')
      setSubmitting(false)
    }
  }

  return (
    <div className="as-modal-overlay" onClick={onClose}>
      <div className="as-modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
          <h2>{mode === 'create' ? 'Add Staff Member' : 'Edit Staff Member'}</h2>
          <button className="as-drawer-close" onClick={onClose}><X size={18} /></button>
        </div>
        <p>{mode === 'create' ? 'Assign a team member to one of the two active staff roles.' : 'Update the staff role or department.'}</p>

        {error && <div className="as-modal-error">{error}</div>}

        {mode === 'create' && (
          <>
            <label className="as-modal-label">Select User</label>
            <input className="as-modal-input" placeholder="Search by name or email…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <div style={{ maxHeight: 160, overflowY: 'auto', marginBottom: 14, border: '1px solid #334155', borderRadius: 8, background: '#0f172a' }}>
              {filteredUsers.map((u) => (
                <div
                  key={u.id}
                  style={{
                    padding: '8px 12px',
                    cursor: 'pointer',
                    background: form.user_id === u.id ? 'rgba(99,102,241,0.12)' : 'transparent',
                    borderBottom: '1px solid #1a2332',
                    color: form.user_id === u.id ? '#e2e8f0' : '#94a3b8',
                    fontSize: 13,
                  }}
                  onClick={() => setForm((f) => ({ ...f, user_id: u.id }))}
                >
                  {u.full_name || u.email} <span style={{ color: '#64748b' }}>{u.email}</span>
                </div>
              ))}
              {filteredUsers.length === 0 && <div style={{ padding: 12, color: '#64748b', fontSize: 12 }}>No users found.</div>}
            </div>
          </>
        )}

        <label className="as-modal-label">Role</label>
        <select className="as-modal-select" value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}>
          <option value="">Select Role…</option>
          {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
        {form.role && (
          <div className="as-role-description">
            {form.role === 'chief'
              ? 'Chief has access to all administrative operations, including staff management.'
              : 'Staff can handle client-side operations only; finance, escrow, risk, and staff management remain restricted.'}
          </div>
        )}

        <label className="as-modal-label">Department</label>
        <input className="as-modal-input" placeholder="e.g. Operations, Finance, Trust & Safety" value={form.department} onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))} />

        <div className="as-modal-actions">
          <button className="as-modal-btn as-modal-btn-cancel" onClick={onClose} disabled={submitting}>Cancel</button>
          <button className="as-modal-btn as-modal-btn-primary" onClick={handleSubmit} disabled={submitting}>
            {submitting ? 'Saving...' : mode === 'create' ? 'Create Staff' : 'Update Staff'}
          </button>
        </div>
      </div>
    </div>
  )
}
