import { Search, Download, Table2, Timeline } from 'lucide-react'

interface Filters {
  search: string
  action_group: string
  action: string
  status: string
  date_from: string
  date_to: string
}

interface Props {
  filters: Filters
  onChange: (f: Filters) => void
  viewMode: 'table' | 'timeline'
  onViewModeChange: (v: 'table' | 'timeline') => void
  onExport: () => void
}

const ACTION_GROUPS = [
  { value: '', label: 'All Groups' },
  { value: 'wallet', label: 'Wallet' },
  { value: 'escrow', label: 'Escrow' },
  { value: 'user', label: 'User' },
  { value: 'staff', label: 'Staff' },
  { value: 'moderation', label: 'Moderation' },
]

const STATUSES = [
  { value: '', label: 'All Statuses' },
  { value: 'success', label: 'Success' },
  { value: 'failure', label: 'Failure' },
  { value: 'pending', label: 'Pending' },
]

export default function AuditLogToolbar({ filters, onChange, viewMode, onViewModeChange, onExport }: Props) {
  const set = (k: keyof Filters, v: string) => onChange({ ...filters, [k]: v })

  return (
    <div className="aa-toolbar">
      <div className="aa-search-wrap">
        <Search size={14} className="aa-search-icon" />
        <input className="aa-search-input" placeholder="Search by ID, email, description…" value={filters.search} onChange={(e) => set('search', e.target.value)} />
      </div>
      <select className="aa-filter-select" value={filters.action_group} onChange={(e) => { set('action_group', e.target.value); set('action', '') }}>
        {ACTION_GROUPS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
      </select>
      <select className="aa-filter-select" value={filters.status} onChange={(e) => set('status', e.target.value)}>
        {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
      </select>
      <input className="aa-filter-select" type="date" value={filters.date_from} onChange={(e) => set('date_from', e.target.value)} style={{ minWidth: 130 }} title="From date" />
      <input className="aa-filter-select" type="date" value={filters.date_to} onChange={(e) => set('date_to', e.target.value)} style={{ minWidth: 130 }} title="To date" />
      <div style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>
        <button className={`aa-toolbar-btn ${viewMode === 'table' ? 'aa-toolbar-btn--active' : ''}`} onClick={() => onViewModeChange('table')} title="Table view"><Table2 size={14} /> Table</button>
        <button className={`aa-toolbar-btn ${viewMode === 'timeline' ? 'aa-toolbar-btn--active' : ''}`} onClick={() => onViewModeChange('timeline')} title="Timeline view"><Timeline size={14} /> Timeline</button>
        <button className="aa-toolbar-btn aa-toolbar-btn--primary" onClick={onExport}><Download size={14} /> Export</button>
      </div>
    </div>
  )
}
