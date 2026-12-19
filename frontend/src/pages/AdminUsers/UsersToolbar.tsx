import { Search, Download } from 'lucide-react'

interface Filters {
  search: string
  role: string
  status: string
  verification: string
}

export default function UsersToolbar({
  filters,
  onChange,
  onExport,
}: {
  filters: Filters
  onChange: (f: Filters) => void
  onExport: () => void
}) {
  return (
    <div className="ad-um-toolbar">
      <div className="ad-um-search-wrap">
        <Search size={15} className="ad-um-search-icon" strokeWidth={2} />
        <input
          className="ad-um-search-input"
          type="text"
          placeholder="Search name or email…"
          value={filters.search}
          onChange={(e) => onChange({ ...filters, search: e.target.value })}
        />
      </div>

      <select
        className="ad-um-filter-select"
        value={filters.role}
        onChange={(e) => onChange({ ...filters, role: e.target.value })}
      >
        <option value="">All Roles</option>
        <option value="buyer">Buyers</option>
        <option value="seller">Sellers</option>
        <option value="staff">Staff</option>
      </select>

      <select
        className="ad-um-filter-select"
        value={filters.status}
        onChange={(e) => onChange({ ...filters, status: e.target.value })}
      >
        <option value="">All Statuses</option>
        <option value="active">Active</option>
        <option value="suspended">Suspended</option>
        <option value="banned">Banned</option>
      </select>

      <select
        className="ad-um-filter-select"
        value={filters.verification}
        onChange={(e) => onChange({ ...filters, verification: e.target.value })}
      >
        <option value="">All Verification</option>
        <option value="pending">Pending</option>
        <option value="verified">Verified</option>
        <option value="rejected">Rejected</option>
      </select>
      <button className="ad-um-toolbar-btn" onClick={onExport} style={{ marginLeft: 'auto' }}>
        <Download size={15} /> Export
      </button>
    </div>
  )
}
