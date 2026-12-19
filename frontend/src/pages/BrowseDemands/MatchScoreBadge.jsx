import { motion } from 'framer-motion'

function scoreColor(score) {
  if (score >= 85) return { bg: '#F0FDF4', color: '#16A34A', border: '#BBF7D0' }
  if (score >= 65) return { bg: '#FFFBEB', color: '#D97706', border: '#FDE68A' }
  return { bg: '#FEF2F2', color: '#DC2626', border: '#FECACA' }
}

export default function MatchScoreBadge({ score, estimated }) {
  const s = Math.max(0, Math.min(100, score ?? 0))
  const c = scoreColor(s)
  return (
    <motion.span
      className="bd-match-badge"
      style={{ background: c.bg, color: c.color, borderColor: c.border }}
      initial={{ scale: 0, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 400, damping: 20, delay: 0.1 }}
    >
      {s}% Match{estimated ? ' (Est.)' : ''}
    </motion.span>
  )
}
