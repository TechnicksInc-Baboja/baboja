import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronDown, Monitor, Laptop, Package, Printer, Box, Code2, Settings2, MoreHorizontal } from 'lucide-react'
import { categoryService } from '../../services'
import { getCategoryPath } from '../../utils/categoryLabels'

const ICON_MAP = [Monitor, Laptop, Package, Printer, Box, Code2, Settings2, MoreHorizontal]
const COLORS = [
  { bg: '#FFF7ED', color: '#EA580C' }, { bg: '#EFF6FF', color: '#2563EB' },
  { bg: '#FFFBEB', color: '#D97706' }, { bg: '#FAF5FF', color: '#7C3AED' },
  { bg: '#FFF0EB', color: '#FF6B35' }, { bg: '#F0FDF4', color: '#16a34a' },
  { bg: '#F8F9FA', color: '#6C757D' }, { bg: '#F1F5F9', color: '#475569' },
]

export default function AllDemandsRight({ onCategoryClick, onViewAllClick }) {
  const nav = useNavigate()
  const [categories, setCategories] = useState([])
  const [categoryError, setCategoryError] = useState(null)

  useEffect(() => {
    categoryService.list().then(res => {
      const results = Array.isArray(res) ? res : res?.results ?? []
      setCategories(Array.isArray(results) ? results : [])
    }).catch((err) => {
      setCategoryError(err instanceof Error ? err.message : 'Could not load categories.')
    })
  }, [])

  const top = categories.filter((category) => !category.parent).slice(0, 8)

  return (
    <div className="adr-panels">

      {/* ── Popular Categories ── */}
      <div className="adr-card">
        <h3 className="adr-card-title">Popular Categories</h3>
        <div className="adr-pop-list">
          {categoryError ? (
            <span role="alert" style={{ fontSize: 12, color: 'var(--danger-600)' }}>{categoryError}</span>
          ) : top.length > 0 ? top.map((cat, i) => {
            const Icon = ICON_MAP[i % ICON_MAP.length]
            const { bg, color } = COLORS[i % COLORS.length]
            return (
              <div
                key={cat.slug ?? cat.id}
                className="adr-pop-item"
                onClick={() => onCategoryClick ? onCategoryClick(cat.id) : nav('/browse?category=' + encodeURIComponent(cat.id))}
              >
                <div className="adr-icon-box" style={{ background: bg }}>
                  <Icon size={13} color={color} strokeWidth={1.8} />
                </div>
                <span className="adr-pop-name">{cat.name}</span>
              </div>
            )
          }) : (
            <span style={{ fontSize: 12, color: 'var(--gray-400)' }}>No categories yet</span>
          )}
        </div>
        <button className="adr-link" onClick={() => onViewAllClick ? onViewAllClick() : nav('/browse')}>
          View all categories <ChevronDown size={13} style={{ rotate: '-90deg' }} />
        </button>
      </div>

      {/* ── Select Category ── */}
      <div className="adr-card">
        <h3 className="adr-card-title">Select Category</h3>
        <p className="adr-card-subtitle">Browse demands by category</p>

        <div className="adr-select-wrap">
          <select
            className="adr-select"
            defaultValue=""
            onChange={(e) => {
              if (!e.target.value) return
              if (onCategoryClick) onCategoryClick(e.target.value)
              else nav('/browse?category=' + encodeURIComponent(e.target.value))
            }}
          >
            <option value="">-- Select a category --</option>
            {categories.map(cat => (
              <option key={cat.id} value={cat.id}>{getCategoryPath(cat, categories)}</option>
            ))}
          </select>
        </div>
      </div>
    </div>
  )
}