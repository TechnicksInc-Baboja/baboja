import { Download } from 'lucide-react'

interface DemandsToolbarProps {
  search: string
  onSearchChange: (v: string) => void
  moderationFilter: string
  onModerationFilterChange: (v: string) => void
  statusFilter: string
  onStatusFilterChange: (v: string) => void
}

const MOD_OPTIONS = [
  { value: '', label: 'All Moderation Status' },
  { value: 'pending_review', label: 'Pending Review' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'revision_requested', label: 'Revision Requested' },
  { value: 'flagged', label: 'Flagged' },
  { value: 'hidden', label: 'Hidden' },
]

const STATUS_OPTIONS = [
  { value: '', label: 'All Demand Status' },
  { value: 'open', label: 'Open' },
  { value: 'matched', label: 'Matched' },
  { value: 'accepted', label: 'Accepted' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
]

export default function DemandsToolbar({ search, onSearchChange, moderationFilter, onModerationFilterChange, statusFilter, onStatusFilterChange, onExport }: DemandsToolbarProps & { onExport: () => void }) {
  return (
    <div className="ad-dm-toolbar">
      <input
        className="ad-dm-search"
        type="text"
        placeholder="Search by title or buyer..."
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
      />
      <select className="ad-dm-filter" value={moderationFilter} onChange={(e) => onModerationFilterChange(e.target.value)}>
        {MOD_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
      <select className="ad-dm-filter" value={statusFilter} onChange={(e) => onStatusFilterChange(e.target.value)}>
        {STATUS_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
      <button className="ad-dm-toolbar-btn" onClick={onExport} style={{ marginLeft: 'auto' }}>
        <Download size={15} /> Export
      </button>
    </div>
  )
}
