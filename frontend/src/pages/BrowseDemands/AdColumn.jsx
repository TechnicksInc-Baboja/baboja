import { Megaphone } from 'lucide-react'

export default function AdColumn() {
  return (
    <div className="bd-ad-column">
      <div className="bd-ad-icon"><Megaphone size={24} strokeWidth={1.5} /></div>
      <h4 className="bd-ad-title">Advertise Here</h4>
      <p className="bd-ad-text">
        Promote your business to buyers actively looking for suppliers.
      </p>
      <span className="bd-ad-coming">Service coming soon</span>
    </div>
  )
}
