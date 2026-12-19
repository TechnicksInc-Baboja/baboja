import { Download } from 'lucide-react'

interface WalletsToolbarProps {
  search: string
  onSearchChange: (v: string) => void
  statusFilter: string
  onStatusFilterChange: (v: string) => void
}

const STATUS_OPTIONS = [
  { value: '', label: 'All Statuses' },
  { value: 'active', label: 'Active' },
  { value: 'locked', label: 'Locked' },
  { value: 'frozen', label: 'Frozen' },
  { value: 'withdrawals_suspended', label: 'Withdrawals Suspended' },
]

export default function WalletsToolbar({ search, onSearchChange, statusFilter, onStatusFilterChange, onExport }: WalletsToolbarProps & { onExport: () => void }) {
  return (
    <div className="ad-wl-toolbar">
      <input
        className="ad-wl-search"
        type="text"
        placeholder="Search by email, name, or wallet ID..."
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
      />
      <select className="ad-wl-filter" value={statusFilter} onChange={(e) => onStatusFilterChange(e.target.value)}>
        {STATUS_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>{opt.label}</option>
        ))}
      </select>
      <button className="ad-wl-toolbar-btn" onClick={onExport} style={{ marginLeft: 'auto' }}>
        <Download size={15} /> Export
      </button>
    </div>
  )
}
