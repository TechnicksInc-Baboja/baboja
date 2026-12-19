import { useState, useRef, useEffect, useCallback } from 'react'
import { Search, Loader2, Clock, TrendingUp } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { searchService } from '../../services/searchService'

const RECENT_KEY = 'rd_recent_searches'
const MAX_RECENT = 10

function getRecent(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')
  } catch {
    return []
  }
}

function addRecent(q: string) {
  const recent = getRecent().filter((s) => s !== q)
  recent.unshift(q)
  if (recent.length > MAX_RECENT) recent.length = MAX_RECENT
  localStorage.setItem(RECENT_KEY, JSON.stringify(recent))
}

interface Suggestion {
  id: number
  title: string
  category_name: string
}

export default function SearchBar() {
  const nav = useNavigate()
  const [query, setQuery] = useState('')
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [activeIdx, setActiveIdx] = useState(-1)

  const inputRef = useRef<HTMLInputElement>(null)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const requestSeqRef = useRef(0)

  const fetchSuggestions = useCallback(async (q: string) => {
    const seq = ++requestSeqRef.current
    if (q.length < 1) {
      setSuggestions([])
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const res = await searchService.suggestions(q)
      // A slower response for an older query must not overwrite newer results.
      if (seq !== requestSeqRef.current) return
      setSuggestions(Array.isArray(res) ? res : [])
    } catch {
      if (seq !== requestSeqRef.current) return
      setSuggestions([])
    } finally {
      if (seq === requestSeqRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    if (query.length < 1) {
      requestSeqRef.current += 1
      setSuggestions([])
      setLoading(false)
      setActiveIdx(-1)
      return
    }
    debounceRef.current = setTimeout(() => fetchSuggestions(query), 250)
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [query, fetchSuggestions])

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  function handleSubmit(q: string) {
    const term = q.trim()
    if (!term) return
    addRecent(term)
    setOpen(false)
    setQuery('')
    nav(`/search?q=${encodeURIComponent(term)}`)
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    const items = suggestions
    const total = items.length
    const searchAllIdx = total

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIdx((prev) => (prev < searchAllIdx ? prev + 1 : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIdx((prev) => (prev > 0 ? prev - 1 : searchAllIdx))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (activeIdx >= 0 && activeIdx < total) {
        handleSubmit(items[activeIdx]!.title)
      } else {
        handleSubmit(query)
      }
    } else if (e.key === 'Escape') {
      setOpen(false)
      inputRef.current?.blur()
    }
  }

  function handleFocus() {
    if (query.length === 0) {
      const recent = getRecent()
      if (recent.length > 0) setOpen(true)
    } else {
      setOpen(true)
    }
  }

  const recent = query.length === 0 ? getRecent() : []

  return (
    <div className="sb-wrap" ref={wrapperRef}>
      <div className="sb-input-wrap">
        <Search size={15} className="sb-icon" />
        <input
          ref={inputRef}
          type="search"
          className="sb-input"
          placeholder="Search demands, products, or categories..."
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setOpen(e.target.value.length > 0)
            setActiveIdx(-1)
          }}
          onKeyDown={handleKeyDown}
          onFocus={handleFocus}
        />
        {loading && <Loader2 size={14} className="sb-spinner" />}
      </div>

      {open && (
        <div className="sb-dropdown">
          {query.length > 0 && suggestions.length === 0 && !loading && (
            <div className="sb-empty">No suggestions found</div>
          )}

          {query.length > 0 && suggestions.length > 0 && (
            <div className="sb-group">
              <div className="sb-group-label">Suggestions</div>
              {suggestions.map((s, i) => (
                <button
                  key={s.id}
                  className={`sb-item${i === activeIdx ? ' sb-item--active' : ''}`}
                  onClick={() => handleSubmit(s.title)}
                  onMouseEnter={() => setActiveIdx(i)}
                >
                  <TrendingUp size={14} className="sb-item-icon" />
                  <div className="sb-item-text">
                    <span className="sb-item-title">{s.title}</span>
                    {s.category_name && (
                      <span className="sb-item-cat">{s.category_name}</span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}

          {query.length > 0 && (
            <button
              className={`sb-item sb-search-all${activeIdx === suggestions.length ? ' sb-item--active' : ''}`}
              onClick={() => handleSubmit(query)}
            >
              <Search size={14} className="sb-item-icon" />
              <span>Search for &ldquo;{query}&rdquo;</span>
            </button>
          )}

          {query.length === 0 && recent.length > 0 && (
            <div className="sb-group">
              <div className="sb-group-label">Recent Searches</div>
              {recent.map((s) => (
                <button
                  key={s}
                  className="sb-item"
                  onClick={() => {
                    setQuery(s)
                    handleSubmit(s)
                  }}
                >
                  <Clock size={14} className="sb-item-icon" />
                  <span>{s}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
