import { useState, type FC } from 'react'
import type { DemandImage } from './types'
import PlaceholderImage from './PlaceholderImage'

interface DemandCardImagesProps {
  images: DemandImage[]
}

function Img({ src, alt, onError }: { src: string; alt: string; onError: () => void }) {
  const [errored, setErrored] = useState(false)
  if (errored) return null
  return <img src={src} alt={alt} loading="lazy" onError={() => { setErrored(true); onError() }} />
}

const DemandCardImages: FC<DemandCardImagesProps> = ({ images }) => {
  const [failedCount, setFailedCount] = useState(0)
  const handleError = () => setFailedCount((c) => c + 1)

  if (!images || images.length === 0 || failedCount >= images.length) {
    return (
      <div className="df-images">
        <PlaceholderImage />
      </div>
    )
  }

  if (images.length === 1) {
    return (
      <div className="df-images">
        <div className="df-image-single">
          <Img src={images[0]!.image} alt={images[0]?.alt_text ?? ''} onError={handleError} />
        </div>
      </div>
    )
  }

  if (images.length === 2) {
    return (
      <div className="df-images">
        <div className="df-image-duo">
          {images.map((img, i) => (
            <div key={i} className="df-image-duo-item">
              <Img src={img.image} alt={img.alt_text ?? ''} onError={handleError} />
            </div>
          ))}
        </div>
      </div>
    )
  }

  const visible = images.slice(0, 4)
  const remaining = images.length - 4

  return (
    <div className="df-images">
      <div className="df-image-grid">
        {visible.map((img, i) => {
          const isLast = i === 3 && remaining > 0
          const cls = `df-image-grid-item${isLast ? ' df-image-grid-overlay' : ''}`
          return (
            <div key={i} className={cls} data-count={isLast ? `+${remaining}` : undefined}>
              <Img src={img.image} alt={img.alt_text ?? ''} onError={handleError} />
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default DemandCardImages
