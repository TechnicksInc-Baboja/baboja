import { useState, useEffect, useCallback, useRef } from 'react'
import { RefreshCw } from 'lucide-react'
import { adminService } from '../../services/adminService'
import ConfirmModal from '../../components/ConfirmModal'
import UsersHeader from './UsersHeader'
import UsersToolbar from './UsersToolbar'
import UsersTable from './UsersTable'
import ProfileDrawer from './ProfileDrawer'
import BulkActionBar from './BulkActionBar'
import AdminExportModal from '../../components/AdminExportModal'
import './AdminUsers.css'

interface UserRow {
  id: number
  email: string
  full_name: string
  first_name: string
  last_name: string
  role: string
  is_staff: boolean
  account_status: string
  verification_status: string | null
  wallet_balance: string
  date_joined: string
  last_login: string | null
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
  wallet: { balance: string; transactions: any[] }
  active_demands: any[]
  active_offers: any[]
  escrow_activity: any[]
  transaction_history: any[]
  date_joined: string
  last_login: string | null
  status_changed_at: string | null
}

interface PageInfo {
  count: number
  page: number
  total_pages: number
  next: string | null
  previous: string | null
}

const INITIAL_FILTERS = { search: '', role: '', status: '', verification: '' }

export default function AdminUsers() {
  const [users, setUsers] = useState<UserRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [filters, setFilters] = useState(INITIAL_FILTERS)
  const [page, setPage] = useState(1)
  const [pageInfo, setPageInfo] = useState<PageInfo | null>(null)
  const [drawerUser, setDrawerUser] = useState<UserDetail | null>(null)
  const [confirmAction, setConfirmAction] = useState<{ action: string; ids: number[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const [showExport, setShowExport] = useState(false)
  const searchRef = useRef(filters.search)

  const fetchUsers = useCallback(async (p: number, f: typeof filters) => {
    setLoading(true)
    setError(null)
    try {
      const params: Record<string, string | number> = { page: p }
      if (f.search) params.search = f.search
      if (f.role) params.role = f.role
      if (f.status) params.status = f.status
      if (f.verification) params.verification = f.verification
      const res: any = await adminService.users(params)
      setUsers(res.results ?? [])
      setPageInfo({
        count: res.count ?? 0,
        page: p,
        total_pages: Math.ceil((res.count ?? 0) / 20),
        next: res.next,
        previous: res.previous,
      })
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load users')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchRef.current !== filters.search) {
        searchRef.current = filters.search
        setPage(1)
        fetchUsers(1, filters)
        return
      }
    }, 300)

    if (timer) {
      return () => clearTimeout(timer)
    }
  }, [filters, fetchUsers])

  // Search is deliberately excluded below: it is debounced by the effect
  // above, so reacting to it here would fire a request on every keystroke.
  useEffect(() => {
    fetchUsers(page, filters)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, filters.role, filters.status, filters.verification, fetchUsers])

  const handleFilterChange = (f: typeof filters) => {
    setFilters(f)
    setPage(1)
  }

  const handleSelectAll = (ids: number[]) => {
    if (ids.every((id) => selected.has(id))) {
      setSelected(new Set())
    } else {
      setSelected(new Set(ids))
    }
  }

  const handleToggleSelect = (id: number) => {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelected(next)
  }

  const handleView = async (user: UserRow) => {
    try {
      const detail = await adminService.userDetail(user.id)
      setDrawerUser(detail as UserDetail)
    } catch {
      setDrawerUser(null)
    }
  }

  const performAction = async (action: string, ids: number[]) => {
    setBusy(true)
    setConfirmAction(null)
    try {
      if (ids.length === 1) {
        const id = ids[0]
        const fn =
          action === 'verify' ? adminService.verifyUser :
          action === 'suspend' ? adminService.suspendUser :
          action === 'ban' ? adminService.banUser :
          adminService.reactivateUser
        await fn(id)
      } else {
        await adminService.bulkAction({ user_ids: ids, action })
      }
      setSelected(new Set())
      setDrawerUser(null)
      fetchUsers(page, filters)
    } catch {
      setBusy(false)
    }
  }

  const getConfirmMessage = (action: string, count: number) => {
    const label = count === 1 ? 'this user' : `these ${count} users`
    switch (action) {
      case 'suspend': return `Are you sure you want to suspend ${label}? They will not be able to log in.`
      case 'ban': return `Are you sure you want to ban ${label}? They will lose access, but an administrator can reactivate the account later.`
      case 'reactivate': return `Are you sure you want to reactivate ${label}?`
      case 'verify': return `Are you sure you want to verify ${count === 1 ? 'this seller' : `these ${count} sellers`}?`
      default: return 'Are you sure?'
    }
  }

  return (
    <div className="ad-um-container">
      <UsersHeader total={pageInfo?.count ?? 0} />

      <UsersToolbar filters={filters} onChange={handleFilterChange} onExport={() => setShowExport(true)} />

      {loading && users.length === 0 ? (
        <div className="ad-um-table-wrap">
          <div className="ad-um-table-card" style={{ padding: 40 }}>
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} style={{ display: 'flex', gap: 12, padding: '12px 0', alignItems: 'center' }}>
                <div className="ad-um-skeleton" style={{ width: 16, height: 16 }} />
                <div className="ad-um-skeleton" style={{ width: '20%', height: 14 }} />
                <div className="ad-um-skeleton" style={{ width: '10%', height: 14 }} />
                <div className="ad-um-skeleton" style={{ width: '10%', height: 14 }} />
                <div className="ad-um-skeleton" style={{ width: '8%', height: 14 }} />
                <div className="ad-um-skeleton" style={{ width: '8%', height: 14 }} />
                <div className="ad-um-skeleton" style={{ width: '10%', height: 14 }} />
                <div className="ad-um-skeleton" style={{ width: '10%', height: 14 }} />
                <div className="ad-um-skeleton" style={{ width: '16%', height: 14 }} />
              </div>
            ))}
          </div>
        </div>
      ) : error ? (
        <div className="ad-um-error-state">
          <div className="ad-um-error-icon">!</div>
          <p className="ad-um-error-text">{error}</p>
          <button className="ad-um-retry-btn" onClick={() => fetchUsers(page, filters)}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      ) : (
        <>
          <UsersTable
            users={users}
            selected={selected}
            onToggleSelect={handleToggleSelect}
            onSelectAll={handleSelectAll}
            onView={handleView}
            onVerify={(id) => setConfirmAction({ action: 'verify', ids: [id] })}
            onSuspend={(id) => setConfirmAction({ action: 'suspend', ids: [id] })}
            onBan={(id) => setConfirmAction({ action: 'ban', ids: [id] })}
            onReactivate={(id) => setConfirmAction({ action: 'reactivate', ids: [id] })}
            loading={loading}
          />

          {/* Pagination */}
          {pageInfo && pageInfo.total_pages > 1 && (
            <div className="ad-um-pagination">
              <button
                className="ad-um-page-btn"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                ‹
              </button>
              {Array.from({ length: Math.min(pageInfo.total_pages, 5) }).map((_, i) => {
                const start = Math.max(1, page - 2)
                const pg = start + i
                if (pg > pageInfo.total_pages) return null
                return (
                  <button
                    key={pg}
                    className={`ad-um-page-btn ${pg === page ? 'ad-um-page-btn--active' : ''}`}
                    onClick={() => setPage(pg)}
                  >
                    {pg}
                  </button>
                )
              })}
              <span className="ad-um-page-info">of {pageInfo.total_pages}</span>
              <button
                className="ad-um-page-btn"
                disabled={page >= pageInfo.total_pages}
                onClick={() => setPage((p) => p + 1)}
              >
                ›
              </button>
            </div>
          )}
        </>
      )}

      {/* Bulk Action Bar */}
      <BulkActionBar
        count={selected.size}
        disabled={busy}
        onAction={(action) => setConfirmAction({ action, ids: Array.from(selected) })}
      />

      {/* Confirm Modal */}
      {confirmAction && (
        <ConfirmModal
          open
          title={
            confirmAction.action === 'verify' ? 'Verify User' :
            confirmAction.action === 'suspend' ? 'Suspend User' :
            confirmAction.action === 'ban' ? 'Ban User' :
            'Reactivate User'
          }
          message={getConfirmMessage(confirmAction.action, confirmAction.ids.length)}
          confirmLabel={
            confirmAction.action === 'suspend' || confirmAction.action === 'ban' ? 'Confirm' : 'Confirm'
          }
          variant={confirmAction.action === 'suspend' || confirmAction.action === 'ban' ? 'danger' : 'primary'}
          onConfirm={() => performAction(confirmAction.action, confirmAction.ids)}
          onCancel={() => { setConfirmAction(null); setBusy(false) }}
          disabled={busy}
        />
      )}

      {/* Profile Drawer */}
      <ProfileDrawer
        user={drawerUser}
        onClose={() => { setDrawerUser(null) }}
        onVerify={(id) => { setDrawerUser(null); setConfirmAction({ action: 'verify', ids: [id] }) }}
        onSuspend={(id) => { setDrawerUser(null); setConfirmAction({ action: 'suspend', ids: [id] }) }}
        onBan={(id) => { setDrawerUser(null); setConfirmAction({ action: 'ban', ids: [id] }) }}
        onReactivate={(id) => { setDrawerUser(null); setConfirmAction({ action: 'reactivate', ids: [id] }) }}
      />

      {showExport && (
        <AdminExportModal
          title="Export Users"
          filename="admin_users"
          exportMethod={({ fmt }) => adminService.usersExport({ ...filters, fmt })}
          onClose={() => setShowExport(false)}
        />
      )}
    </div>
  )
}
