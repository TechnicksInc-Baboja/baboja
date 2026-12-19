import { useState, useEffect, useCallback } from 'react'
import { RefreshCw } from 'lucide-react'
import { adminService } from '../../services/adminService'
import OrdersHeader from './OrdersHeader'
import OrdersToolbar from './OrdersToolbar'
import OrdersTable from './OrdersTable'
import AdminExportModal from '../../components/AdminExportModal'
import '../AdminAnalytics/AdminAnalytics.css'
import './AdminOrders.css'

const PAGE_SIZE = 20

export default function AdminOrders() {
  const [orders, setOrders] = useState<any[]>([])
  const [metrics, setMetrics] = useState<any>(null)
  const [metricsError, setMetricsError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [showExport, setShowExport] = useState(false)

  const fetchOrders = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params: any = { page, page_size: PAGE_SIZE }
      if (search) params.search = search
      if (statusFilter) params.status = statusFilter
      const res: any = await adminService.orders(params)
      setOrders(res.results ?? [])
      setTotalCount(res.count ?? 0)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load orders')
    } finally {
      setLoading(false)
    }
  }, [page, search, statusFilter])

  const fetchMetrics = useCallback(async () => {
    setMetricsError(null)
    try {
      const res: any = await adminService.orderAnalytics()
      setMetrics(res)
    } catch (err: unknown) {
      setMetricsError(err instanceof Error ? err.message : 'Failed to load order metrics')
    }
  }, [])

  useEffect(() => { fetchOrders() }, [fetchOrders])
  useEffect(() => { fetchMetrics() }, [fetchMetrics])

  const totalPages = Math.ceil(totalCount / PAGE_SIZE)

  if (error && orders.length === 0) {
    return (
      <div className="ao-container">
        <div className="ao-error-state">
          <div className="ao-error-icon">!</div>
          <p className="ao-error-text">{error}</p>
          <button className="ao-retry-btn" onClick={fetchOrders}><RefreshCw size={14} /> Retry</button>
        </div>
      </div>
    )
  }

  return (
    <div className="ao-container">
      <OrdersHeader metrics={metrics} />
      {metricsError && (
        <div className="ao-metrics-error" role="alert">
          <span>Order summary unavailable: {metricsError}</span>
          <button type="button" onClick={fetchMetrics}>Retry</button>
        </div>
      )}
      <OrdersToolbar
        search={search}
        onSearchChange={(v) => { setSearch(v); setPage(1) }}
        statusFilter={statusFilter}
        onStatusFilterChange={(v) => { setStatusFilter(v); setPage(1) }}
        onExport={() => setShowExport(true)}
      />

      {loading && orders.length === 0 ? (
        <div className="ao-table-wrap">
          <div style={{ padding: 40, textAlign: 'center', color: '#9ca3af', fontSize: 13 }}>Loading orders…</div>
        </div>
      ) : (
        <OrdersTable
          orders={orders}
          page={page}
          totalPages={totalPages}
          onPageChange={setPage}
        />
      )}

      {showExport && (
        <AdminExportModal
          title="Export Orders"
          filename="admin_orders"
          exportMethod={({ fmt }) => adminService.ordersExport({ search, status: statusFilter, fmt })}
          onClose={() => setShowExport(false)}
        />
      )}
    </div>
  )
}
