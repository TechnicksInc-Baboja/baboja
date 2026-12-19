import { Link } from 'react-router-dom'
import { Compass } from 'lucide-react'
import { useApp } from '../context/AppContext'

/**
 * Route-level presentation gate for an optionally available surface.
 *
 * The flag comes from the public `/api/discovery/status/` endpoint and only
 * controls what the website renders. The backend independently refuses the
 * disabled feature's endpoints, so this is UX, not security.
 */
export default function FeatureGate({ flag, title, message, children }) {
  const { discoveryFlags } = useApp()
  if (discoveryFlags?.[flag] !== false) return children

  return (
    <div className="br-empty" role="status">
      <div className="br-empty-icon"><Compass size={28} /></div>
      <h3>{title}</h3>
      <p>{message}</p>
      <Link className="br-empty-btn" to="/">Back to the feed</Link>
    </div>
  )
}
