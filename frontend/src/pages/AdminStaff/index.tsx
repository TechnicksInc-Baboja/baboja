import { useState, useEffect, useCallback, useRef } from 'react'
import { adminService } from '../../services/adminService'
import StaffHeader from './StaffHeader'
import StaffToolbar from './StaffToolbar'
import StaffTable from './StaffTable'
import StaffFormModal from './StaffFormModal'
import StaffDetailDrawer from './StaffDetailDrawer'
import PermissionMatrix from './PermissionMatrix'
import ConfirmModal from '../../components/ConfirmModal'
import AdminExportModal from '../../components/AdminExportModal'
import './AdminStaff.css'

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

interface StaffDetail extends StaffRow {
  user_is_active: boolean
  user_account_status: string
  user_joined: string
  assigned_by_name: string | null
  activity_logs: Array<{ id: number; action: string; resource_type: string; resource_id: number | null; description: string; performed_by_email: string | null; created_at: string }>
}

interface SimpleUser {
  id: number
  email: string
  full_name: string
}

const INITIAL_FILTERS = { search: '', role: '', is_active: '' }

export default function AdminStaff() {
  const [staff, setStaff] = useState<StaffRow[]>([])
  const [stats, setStats] = useState<any>(null)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filters, setFilters] = useState(INITIAL_FILTERS)
  const searchRef = useRef(filters.search)

  const [users, setUsers] = useState<SimpleUser[]>([])

  const [formModal, setFormModal] = useState<{ mode: 'create' | 'edit'; initial?: any } | null>(null)
  const [detailDrawer, setDetailDrawer] = useState<StaffDetail | null>(null)
  const [permMatrixOpen, setPermMatrixOpen] = useState(false)
  const [showExport, setShowExport] = useState(false)
  const [confirmAction, setConfirmAction] = useState<{ id: number; action: string; name: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const fetchStaff = useCallback(async (p: number, f: typeof filters) => {
    setLoading(true); setError('')
    try {
      const params: any = { page: p }
      if (f.search) params.search = f.search
      if (f.role) params.role = f.role
      if (f.is_active) params.is_active = f.is_active
      const data = await adminService.staff(params) as any
      setStaff(data.results || [])
      setTotalPages(Math.ceil(data.count / 20) || 1)
      setTotalCount(data.count)
    } catch (e: any) {
      setError(e.message || 'Failed to load staff')
    } finally { setLoading(false) }
  }, [])

  const fetchStats = useCallback(async () => {
    try { setStats(await adminService.staffStats()) } catch { /* ignore */ }
  }, [])

  const fetchUsers = useCallback(async () => {
    try {
      const data = await adminService.users({ page: 1 }) as any
      const count = data.count || 0
      let allUsers = data.results || []
      const pages = Math.ceil(count / 20)
      for (let p = 2; p <= pages; p++) {
        const next = await adminService.users({ page: p }) as any
        allUsers = allUsers.concat(next.results || [])
      }
      setUsers(allUsers.map((u: any) => ({ id: u.id, email: u.email, full_name: u.full_name || u.email })))
    } catch { /* ignore */ }
  }, [])

  useEffect(() => { fetchStats(); fetchUsers() }, [fetchStats, fetchUsers])

  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchRef.current !== filters.search) {
        searchRef.current = filters.search
        setPage(1)
        fetchStaff(1, filters)
        return
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [filters, fetchStaff])

  // Search is deliberately excluded below: it is debounced by the effect
  // above, so reacting to it here would fire a request on every keystroke.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchStaff(page, filters) }, [page, filters.role, filters.is_active, fetchStaff])

  const handleFilterChange = (f: typeof filters) => { setFilters(f); setPage(1) }

  const handleCreate = async (data: any) => {
    await adminService.staffCreate({ user_id: data.user_id, role: data.role, department: data.department })
    setFormModal(null)
    fetchStaff(page, filters)
    fetchStats()
  }

  const handleEdit = async (data: any) => {
    const payload: any = {}
    if (data.role) payload.role = data.role
    if (data.department !== undefined) payload.department = data.department
    const id = formModal?.initial?.id
    if (!id) return
    await adminService.staffUpdate(id, payload)
    setFormModal(null)
    setDetailDrawer(null)
    fetchStaff(page, filters)
    fetchStats()
  }

  const handleToggleActive = async (id: number, name: string) => {
    const target = staff.find((s) => s.id === id)
    const action = target?.is_active ? 'disable' : 'enable'
    setConfirmAction({ id, action, name })
  }

  const confirmToggleActive = async () => {
    if (!confirmAction) return
    setBusy(true)
    try {
      await adminService.staffToggleActive(confirmAction.id, { note: `Staff ${confirmAction.action}d via admin panel.` })
      setConfirmAction(null)
      setDetailDrawer(null)
      fetchStaff(page, filters)
      fetchStats()
    } catch { /* ignore */ }
    finally { setBusy(false) }
  }

  const handleViewDetail = async (s: StaffRow) => {
    try {
      const detail = await adminService.staffDetail(s.id) as StaffDetail
      setDetailDrawer(detail)
    } catch { /* ignore */ }
  }

  const openEditForm = (s: StaffRow) => {
    setFormModal({
      mode: 'edit',
      initial: {
        user_id: s.user_id,
        role: s.role,
        department: s.department,
      },
    })
  }

  return (
    <div className="as-container">
      <StaffHeader stats={stats} />

      <StaffToolbar filters={filters} onChange={handleFilterChange} onAdd={() => setFormModal({ mode: 'create' })} onExport={() => setShowExport(true)} />

      <div style={{ padding: '0 24px', marginBottom: 12 }}>
        <button className="as-action-btn" onClick={() => setPermMatrixOpen(true)} style={{ background: 'rgba(99,102,241,0.06)', borderColor: '#6366f1', color: '#6366f1' }}>
          View Permission Matrix
        </button>
      </div>

      {error && <div className="as-error">{error}</div>}

      {loading && staff.length === 0 ? (
        <div className="as-loading"><div className="as-spinner" /> Loading staff...</div>
      ) : (
        <StaffTable
          staff={staff}
          onView={handleViewDetail}
          onEdit={openEditForm}
          onToggleActive={(s) => handleToggleActive(s.id, s.user_name)}
        />
      )}

      {totalPages > 1 && (
        <div className="as-pagination">
          <button className="as-page-btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button>
          {Array.from({ length: Math.min(totalPages, 5) }).map((_, i) => {
            const start = Math.max(1, page - 2)
            const pg = start + i
            if (pg > totalPages) return null
            return <button key={pg} className={`as-page-btn ${pg === page ? 'as-page-btn--active' : ''}`} onClick={() => setPage(pg)}>{pg}</button>
          })}
          <span className="as-page-info">of {totalPages} ({totalCount})</span>
          <button className="as-page-btn" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>›</button>
        </div>
      )}

      {formModal && (
        <StaffFormModal
          mode={formModal.mode}
          initial={formModal.initial}
          users={users}
          onSubmit={formModal.mode === 'create' ? handleCreate : handleEdit}
          onClose={() => setFormModal(null)}
        />
      )}

      {detailDrawer && (
        <StaffDetailDrawer
          staff={detailDrawer}
          onClose={() => setDetailDrawer(null)}
          onEdit={(id) => {
            const row = staff.find((s) => s.id === id)
            if (row) openEditForm(row)
          }}
          onToggleActive={(id) => {
            const row = staff.find((s) => s.id === id)
            if (row) handleToggleActive(id, row.user_name)
          }}
        />
      )}

      {permMatrixOpen && <PermissionMatrix onClose={() => setPermMatrixOpen(false)} />}

      {showExport && (
        <AdminExportModal
          title="Export Staff"
          filename="admin_staff"
          exportMethod={({ fmt }) => adminService.staffExport({ ...filters, fmt })}
          onClose={() => setShowExport(false)}
        />
      )}

      {confirmAction && (
        <ConfirmModal
          open
          title={confirmAction.action === 'disable' ? 'Disable Staff' : 'Enable Staff'}
          message={`Are you sure you want to ${confirmAction.action} ${confirmAction.name}?`}
          confirmLabel={confirmAction.action === 'disable' ? 'Disable' : 'Enable'}
          variant={confirmAction.action === 'disable' ? 'danger' : 'primary'}
          onConfirm={confirmToggleActive}
          onCancel={() => setConfirmAction(null)}
          disabled={busy}
        />
      )}
    </div>
  )
}
