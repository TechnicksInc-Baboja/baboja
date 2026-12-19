import type { FC } from 'react'

type BadgeVariant = 'status' | 'urgency'

interface BadgeProps {
  variant: BadgeVariant
  value: string
}

const CLASSES: Record<string, string> = {
  open: 'df-badge--status-open',
  matched: 'df-badge--status-matched',
  accepted: 'df-badge--status-accepted',
  completed: 'df-badge--status-completed',
  cancelled: 'df-badge--status-cancelled',
  urgent: 'df-badge--urgency-urgent',
  high: 'df-badge--urgency-high',
  medium: 'df-badge--urgency-medium',
  low: 'df-badge--urgency-low',
}

const LABELS: Record<string, string> = {
  urgent: 'Urgent',
  high: 'High Priority',
  medium: 'Medium Priority',
  low: 'Low Priority',
  open: 'Open',
  matched: 'Matched',
  accepted: 'Accepted',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

const Badge: FC<BadgeProps> = ({ variant, value }) => {
  // status/urgency can be missing on partially hydrated items (e.g. pages
  // still loading) — degrade to an unstyled neutral badge.
  const key = value ? value.toLowerCase() : ''
  const extra = variant === 'status' ? CLASSES[key] : CLASSES[key]
  const label = LABELS[key] ?? value

  return (
    <span className={`df-badge ${extra ?? ''}`}>
      {label}
    </span>
  )
}

export default Badge
