import { Info } from 'lucide-react'

export default function DashboardNotice() {
  return (
    <div className="db-notice" role="note">
      <Info size={15} className="db-notice-icon" />
      <p>These counts come from your live account. Wallet and escrow actions run from the Wallet and Orders screens.</p>
    </div>
  )
}
