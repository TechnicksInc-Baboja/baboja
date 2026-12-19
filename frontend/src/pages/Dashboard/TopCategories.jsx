import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../../context/AppContext'
import { categoryService, buyerRequestService } from '../../services'

export default function TopCategories() {
  const nav = useNavigate()
  const { isBuyer } = useApp()
  const [categories, setCategories] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const catList = await categoryService.list()
        if (cancelled) return
        const cats = Array.isArray(catList) ? catList : (catList.results ?? [])
        if (cats.length === 0) { setCategories([]); return }

        let reqCounts = {}
        try {
          const reqs = await buyerRequestService.list({ page_size: 200 })
          const items = Array.isArray(reqs) ? reqs : (reqs.results ?? [])
          reqCounts = items.reduce((acc, r) => {
            const name = r.category_name ?? r.category?.name ?? ''
            if (name) acc[name] = (acc[name] ?? 0) + 1
            return acc
          }, {})
        } catch { /* counts optional */ }

        if (cancelled) return
        const top = cats
          .map((c) => ({ id: c.id, name: c.name, count: reqCounts[c.name] ?? 0 }))
          .sort((a, b) => b.count - a.count)
          .slice(0, 5)
          .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))

        setCategories(top)
      } catch {
        if (cancelled) return
        setFailed(true)
        setCategories([])
      }
    })()
    return () => { cancelled = true }
  }, [])

  const items = categories

  return (
    <div className="rp-section">
      <h3 className="rp-title">Top Categories</h3>
      <div className="rp-cat-list">
        {items === null ? (
          <div className="rp-cat-item" style={{ justifyContent: 'center', color: 'var(--gray-400)' }}>
            Loading…
          </div>
        ) : failed ? (
          <div className="rp-cat-item" style={{ justifyContent: 'center', color: 'var(--gray-400)' }}>
            Couldn't load categories
          </div>
        ) : items.length === 0 ? (
          <div className="rp-cat-item" style={{ justifyContent: 'center', color: 'var(--gray-400)' }}>
            No categories available
          </div>
        ) : (
          items.map(({ id, name, count }) => (
            <div key={name} className="rp-cat-item"
                 onClick={() => nav(isBuyer
                   ? '/explore?category=' + encodeURIComponent(id)
                   : '/browse?category=' + encodeURIComponent(name))}>
              <span className="rp-cat-name">{name}</span>
              <span className="rp-cat-count">{count}</span>
            </div>
          ))
        )}
      </div>
      <button className="rp-link" onClick={() => nav(isBuyer ? '/explore' : '/browse')}>
        {isBuyer ? 'Explore all categories' : 'Browse all categories'}
      </button>
    </div>
  )
}
