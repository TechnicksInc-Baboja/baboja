import { Sparkles } from 'lucide-react'

export default function WelcomeBanner({ name, role, avatar }) {
  const now = new Date()
  const hour = now.getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'

  const roleLabel = role === 'seller' ? 'Seller Dashboard' : 'Buyer Dashboard'
  const roleHint = role === 'seller'
    ? 'Find matching demands, submit offers, and track your sales.'
    : 'Post demands, compare offers, and manage your purchases.'

  return (
    <div className="wb-card">
      <div className="wb-left">
        <p className="wb-eyebrow">Welcome back</p>
        <h2 className="wb-greeting">{greeting}, {name}</h2>
        <p className="wb-role-label">{roleLabel}</p>
        <p className="wb-hint">{roleHint}</p>
      </div>
      <div className="wb-right">
        {avatar
          ? <img className="wb-avatar" src={avatar} alt={`${name} avatar`} />
          : <Sparkles size={28} strokeWidth={1.5} className="wb-sparkle" />}
      </div>
    </div>
  )
}
