import { Navigate } from 'react-router-dom'
import { useApp } from '../../context/AppContext'

export default function BuyerExploreRedirect({ children }) {
  const { isBuyer, isSeller, initializing } = useApp()

  if (initializing) return null
  if (isBuyer && !isSeller) return <Navigate to="/explore" replace />
  return children
}
