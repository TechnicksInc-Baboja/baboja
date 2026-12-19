import { Search, Plus, Download } from 'lucide-react'

interface Filters {
  search: string
  role: string
  is_active: string
}

interface Props {
  filters: Filters
  onChange: (f: Filters) => void
  onAdd: () => void
  onExport: () => void
}

const ROLES = [
  { value: '', label: 'All Roles' },
  { value: 'chief', label: 'Chief' },
  { value: 'staff', label: 'Staff' },
]

export default function StaffToolbar({ filters, onChange, onAdd, onExport }: Props) {
  return (
    <div className="as-toolbar">
      <div className="as-search-wrap">
        <Search size={15} className="as-search-icon" />
        <input
          className="as-search-input"
          type="text"
          placeholder="Search name or email…"
          value={filters.search}
          onChange={(e) => onChange({ ...filters, search: e.target.value })}
        />
      </div>
      <select className="as-filter-select" value={filters.role} onChange={(e) => onChange({ ...filters, role: e.target.value })}>
        {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
      </select>
      <select className="as-filter-select" value={filters.is_active} onChange={(e) => onChange({ ...filters, is_active: e.target.value })}>
        <option value="">All Status</option>
        <option value="true">Active</option>
        <option value="false">Inactive</option>
      </select>
      <button className="as-add-btn" onClick={onAdd}><Plus size={15} /> Add Staff</button>
      <button className="as-toolbar-btn" onClick={onExport} style={{ marginLeft: 'auto' }}>
        <Download size={15} /> Export
      </button>
    </div>
  )
}
