import { Download } from 'lucide-react'

interface EscrowsToolbarProps {
  search: string
  onSearchChange: (v: string) => void
  statusFilter: string
  onStatusFilterChange: (v: string) => void
}

const STATUS_OPTIONS = [
  { value: '', label: 'All Statuses' },
  { value: 'pending', label: 'Pending' },
  { value: 'verification_pending', label: 'Verification Pending' },
  { value: 'verified', label: 'Verified' },
  { value: 'funded', label: 'Funded' },
  { value: 'locked', label: 'Locked' },
  { value: 'disputed', label: 'Disputed' },
  { value: 'under_review', label: 'Under Review' },
  { value: 'released', label: 'Released' },
  { value: 'refunded', label: 'Refunded' },
  { value: 'settled', label: 'Settled' },
  { value: 'cancelled', label: 'Cancelled' },
]

export default function EscrowsToolbar({ search, onSearchChange, statusFilter, onStatusFilterChange, onExport }: EscrowsToolbarProps & { onExport: () => void }) {
  return (
    <div className="ad-es-toolbar">
      <input
        className="ad-es-search"
        type="text"
        placeholder="Search by order number, buyer, or seller..."
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
      />
      <select className="ad-es-filter" value={statusFilter} onChange={(e) => onStatusFilterChange(e.target.value)}>
        {STATUS_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
      <button className="ad-es-toolbar-btn" onClick={onExport} style={{ marginLeft: 'auto' }}>
        <Download size={15} /> Export
      </button>
    </div>
  )
}
