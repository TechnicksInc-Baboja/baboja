interface TimelineEvent {
  id: number
  event_type: string
  event_label: string
  description: string
  triggered_by_name: string | null
  created_at: string
}

const TIMELINE_ICONS: Record<string, string> = {
  demand_created: '📋',
  offer_submitted: '📩',
  offer_accepted: '✅',
  order_created: '📦',
  escrow_funded: '💰',
  processing_started: '⚙️',
  ready_for_delivery: '📤',
  shipped: '🚚',
  delivered: '📬',
  buyer_confirmed: '👍',
  escrow_released: '💵',
  order_completed: '🎉',
  order_cancelled: '❌',
  order_refunded: '💸',
  dispute_opened: '⚖️',
  admin_frozen: '🧊',
  admin_paused: '⏸️',
  admin_resumed: '▶️',
  admin_contacted_buyer: '📞',
  admin_contacted_seller: '📞',
  note_added: '📝',
}

function dotClass(eventType: string): string {
  if (eventType.includes('complete') || eventType.includes('released') || eventType.includes('confirmed')) return 'ao-timeline-dot--completed'
  if (eventType.includes('cancelled') || eventType.includes('refunded')) return 'ao-timeline-dot--cancelled'
  if (eventType.includes('dispute')) return 'ao-timeline-dot--disputed'
  if (eventType.startsWith('admin_')) return 'ao-timeline-dot--admin'
  return 'ao-timeline-dot--current'
}

function fmtTime(s: string) {
  const d = new Date(s)
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export default function OrderTimeline({ events }: { events: TimelineEvent[] }) {
  if (!events || events.length === 0) {
    return <div style={{ fontSize: 13, color: '#9ca3af', padding: 12 }}>No timeline events yet.</div>
  }

  return (
    <div className="ao-timeline">
      {events.map(e => (
        <div key={e.id} className="ao-timeline-item">
          <div className={`ao-timeline-dot ${dotClass(e.event_type)}`} />
          <div className="ao-timeline-event">{TIMELINE_ICONS[e.event_type] || '•'} {e.event_label}</div>
          {e.description && <div className="ao-timeline-desc">{e.description}</div>}
          <div className="ao-timeline-time">
            {fmtTime(e.created_at)}
            {e.triggered_by_name && <span className="ao-timeline-trigger"> by {e.triggered_by_name}</span>}
          </div>
        </div>
      ))}
    </div>
  )
}
