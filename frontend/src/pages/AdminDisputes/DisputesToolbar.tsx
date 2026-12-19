import { Download } from 'lucide-react'

interface DisputesToolbarProps {
  search: string
  onSearchChange: (v: string) => void
  statusFilter: string
  onStatusFilterChange: (v: string) => void
  priorityFilter: string
  onPriorityFilterChange: (v: string) => void
}

export default function DisputesToolbar({
  search, onSearchChange,
  statusFilter, onStatusFilterChange,
  priorityFilter, onPriorityFilterChange,
  onExport,
}: DisputesToolbarProps & { onExport: () => void }) {
  return (
    <div className="ad-rd-toolbar">
      <input
        className="ad-rd-search"
        placeholder="Search by ID, order, buyer, seller, or reason..."
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
      />
      <select className="ad-rd-filter" value={statusFilter} onChange={(e) => onStatusFilterChange(e.target.value)}>
        <option value="">All Status</option>
        <option value="open">Open</option>
        <option value="reviewing">Reviewing</option>
        <option value="resolved">Resolved</option>
        <option value="rejected">Rejected</option>
      </select>
      <select className="ad-rd-filter" value={priorityFilter} onChange={(e) => onPriorityFilterChange(e.target.value)}>
        <option value="">All Priority</option>
        <option value="low">Low</option>
        <option value="medium">Medium</option>
        <option value="high">High</option>
        <option value="critical">Critical</option>
      </select>
      <button className="ad-rd-toolbar-btn" onClick={onExport} style={{ marginLeft: 'auto' }}>
        <Download size={15} /> Export
      </button>
    </div>
  )
}
