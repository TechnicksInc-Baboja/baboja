import { Download } from 'lucide-react'

interface OffersToolbarProps {
  search: string
  onSearchChange: (v: string) => void
  moderationFilter: string
  onModerationFilterChange: (v: string) => void
  statusFilter: string
  onStatusFilterChange: (v: string) => void
}

export default function OffersToolbar({
  search, onSearchChange,
  moderationFilter, onModerationFilterChange,
  statusFilter, onStatusFilterChange,
  onExport,
}: OffersToolbarProps & { onExport: () => void }) {
  return (
    <div className="ad-of-toolbar">
      <input
        className="ad-of-search"
        placeholder="Search by seller or demand title..."
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
      />
      <select className="ad-of-filter" value={moderationFilter} onChange={(e) => onModerationFilterChange(e.target.value)}>
        <option value="">All Moderation Status</option>
        <option value="pending_review">Pending Review</option>
        <option value="approved">Approved</option>
        <option value="rejected">Rejected</option>
        <option value="flagged">Flagged</option>
        <option value="escalated">Escalated</option>
      </select>
      <select className="ad-of-filter" value={statusFilter} onChange={(e) => onStatusFilterChange(e.target.value)}>
        <option value="">All Offer Status</option>
        <option value="pending">Pending</option>
        <option value="accepted">Accepted</option>
        <option value="rejected">Rejected</option>
        <option value="expired">Expired</option>
        <option value="withdrawn">Withdrawn</option>
      </select>
      <button className="ad-of-toolbar-btn" onClick={onExport} style={{ marginLeft: 'auto' }}>
        <Download size={15} /> Export
      </button>
    </div>
  )
}
