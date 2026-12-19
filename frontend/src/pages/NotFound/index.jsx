import { Link } from 'react-router-dom'
import { Compass } from 'lucide-react'

export default function NotFoundPage() {
  return (
    <div className="msg-main">
      <div className="msg-empty">
        <Compass size={48} />
        <h3>Page not found</h3>
        <p>The page you were looking for does not exist or has moved.</p>
        <Link to="/" className="br-retry-btn" style={{ marginTop: 12 }}>
          Back to demands
        </Link>
      </div>
    </div>
  )
}
