import { useState } from 'react'
import { X, ChevronDown } from 'lucide-react'

const CATEGORIES = [
  'Office Furniture',
  'Electronics',
  'Printing & Stationery',
  'Industrial Supplies',
  'Packaging',
  'IT & Software',
  'Services',
  'Other',
]

export default function CategoryModal({ onClose }) {
  const [selected, setSelected] = useState('')
  const [dropOpen, setDropOpen] = useState(true)

  return (
    <div className="cm-overlay" onClick={onClose}>
      <div className={`cm-card${selected ? ' cm-card--has-selection' : ''}`} onClick={(e) => e.stopPropagation()}>

        <div className="cm-header">
          <div>
            <h3 className="cm-title">Browse Categories</h3>
            <p className="cm-subtitle">Choose a category to continue</p>
          </div>
          <button className="cm-close" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="cm-body">
          <div className="cm-select-wrap">
            <button
              className="cm-select-trigger"
              onClick={() => setDropOpen((v) => !v)}
            >
              <span style={{ color: selected ? '#2C3E50' : '#94a3b8' }}>
                {selected || '-- Select a category --'}
              </span>
              <ChevronDown
                size={15}
                style={{ transform: dropOpen ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }}
              />
            </button>

            {dropOpen && (
              <div className="cm-dropdown">
                {CATEGORIES.map((cat) => (
                  <div
                    key={cat}
                    className={`cm-option${selected === cat ? ' cm-option--selected' : ''}`}
                    onClick={() => { setSelected(cat); setDropOpen(false) }}
                  >
                    {cat}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Popular category chips */}
          <div className="cm-chips-wrap">
            <p className="cm-chips-label">Popular Categories</p>
            <div className="cm-chips">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  className={`cm-chip${selected === cat ? ' cm-chip--active' : ''}`}
                  onClick={() => setSelected(cat === selected ? '' : cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Footer actions */}
          <div className="cm-actions">
            <button className="cm-btn cm-btn--primary" onClick={onClose}>
              Apply Filters
            </button>
            <button className="cm-btn cm-btn--ghost" onClick={onClose}>
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
