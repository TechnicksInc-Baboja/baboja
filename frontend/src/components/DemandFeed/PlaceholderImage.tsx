import { ImageOff } from 'lucide-react'
import type { FC } from 'react'

const PlaceholderImage: FC = () => (
  <div className="df-placeholder">
    <div className="df-placeholder-icon">
      <ImageOff size={28} strokeWidth={1.5} />
    </div>
    <span className="df-placeholder-text">No Image Available</span>
  </div>
)

export default PlaceholderImage
