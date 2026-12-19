import { Download } from 'lucide-react'

const ORDER_STATUSES = [
  { value: '', label: 'All Statuses' },
  { value: 'pending_payment', label: 'Pending Payment' },
  { value: 'escrow_funded', label: 'Escrow Funded' },
  { value: 'processing', label: 'Processing' },
  { value: 'ready_for_delivery', label: 'Ready for Delivery' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'awaiting_buyer_confirmation', label: 'Awaiting Confirmation' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'refunded', label: 'Refunded' },
  { value: 'disputed', label: 'Disputed' },
  { value: 'frozen', label: 'Frozen' },
  { value: 'paused', label: 'Paused' },
]

interface OrdersToolbarProps {
  search: string
  onSearchChange: (v: string) => void
  statusFilter: string
  onStatusFilterChange: (v: string) => void
}

export default function OrdersToolbar({ search, onSearchChange, statusFilter, onStatusFilterChange, onExport }: OrdersToolbarProps & { onExport: () => void }) {
  return (
    <div className="ao-toolbar">
      <input
        className="ao-search-input"
        type="text"
        placeholder="Search by order number, buyer, seller, or demand title…"
        value={search}
        onChange={e => onSearchChange(e.target.value)}
      />
      <select className="ao-status-select" value={statusFilter} onChange={e => onStatusFilterChange(e.target.value)}>
        {ORDER_STATUSES.map(s => (
          <option key={s.value} value={s.value}>{s.label}</option>
        ))}
      </select>
      <button className="ao-toolbar-btn" onClick={onExport} style={{ marginLeft: 'auto' }}>
        <Download size={15} /> Export
      </button>
    </div>
  )
}
