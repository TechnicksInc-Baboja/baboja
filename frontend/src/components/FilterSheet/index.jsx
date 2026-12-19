import { useState } from 'react'
import { Search, X } from 'lucide-react'

import { getCategoryPath } from '../../utils/categoryLabels'

const SORT_OPTIONS = [
  { label: 'Newest First', value: 'newest' },
  { label: 'Oldest First', value: 'oldest' },
  { label: 'Most Bids', value: 'bids' },
  { label: 'Budget: Low to High', value: 'budget_low' },
  { label: 'Budget: High to Low', value: 'budget_high' },
]

export default function FilterSheet({
  onClose,
  onApply,
  filters,
  categories = [],
  locations = [],
  categoryError,
}) {
  const [search, setSearch] = useState(filters.search ?? '')
  const [category, setCategory] = useState(filters.category ?? '')
  const [location, setLocation] = useState(filters.location ?? '')
  const [sortBy, setSortBy] = useState(filters.sortBy ?? 'newest')
  const parentCategories = categories.filter((item) => !item.parent)

  const applyFilters = () => {
    onApply({ search, category, location, sortBy })
    onClose()
  }

  return (
    <div className="fs-overlay" onClick={onClose}>
      <div className="fs-sheet" onClick={(event) => event.stopPropagation()}>
        <div className="fs-header">
          <span className="fs-handle" />
          <h3 className="fs-title">Filters</h3>
          <button className="fs-close" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="fs-body">
          <div className="fs-search-wrap">
            <Search size={15} className="fs-search-icon" />
            <input
              type="search"
              className="fs-search-input"
              placeholder="Search demands..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Search demands"
            />
          </div>

          <div className="fs-field">
            <label className="fs-label" htmlFor="fs-category">Category</label>
            <select
              id="fs-category"
              className="fs-select"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              <option value="">All Categories</option>
              {categories.map((item) => (
                <option key={item.id} value={String(item.id)}>
                  {getCategoryPath(item, categories)}
                </option>
              ))}
            </select>
            {categoryError && <p role="alert">{categoryError}</p>}
          </div>

          <div className="fs-field">
            <label className="fs-label" htmlFor="fs-location">Location</label>
            <select
              id="fs-location"
              className="fs-select"
              value={location}
              onChange={(event) => setLocation(event.target.value)}
            >
              <option value="">All Locations</option>
              {locations.map((item) => (
                <option key={item.name} value={item.name}>{item.name}</option>
              ))}
            </select>
          </div>

          <div className="fs-field">
            <label className="fs-label" htmlFor="fs-sort">Sort by</label>
            <select
              id="fs-sort"
              className="fs-select"
              value={sortBy}
              onChange={(event) => setSortBy(event.target.value)}
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>

          <div className="fs-field">
            <span className="fs-label">Parent Categories</span>
            <div className="fs-chips">
              {parentCategories.map((item) => (
                <button
                  key={item.id}
                  className={`fs-chip${category === String(item.id) ? ' fs-chip--active' : ''}`}
                  onClick={() => setCategory(category === String(item.id) ? '' : String(item.id))}
                >
                  {item.name}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="fs-footer">
          <button className="fs-btn fs-btn--primary" onClick={applyFilters}>Apply Filters</button>
          <button className="fs-btn fs-btn--ghost" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  )
}
