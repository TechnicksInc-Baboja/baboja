import { useMemo, useState } from 'react'
import { ChevronDown, Search, X } from 'lucide-react'
import { getCategoryPath } from '../../utils/categoryLabels'
import './CategoryExplorer.css'

const CATEGORY_ALIASES = {
  vehicles: 'car cars auto automobile motorbike motorcycle truck van',
  property: 'real estate house houses apartment apartments land rental rent',
  'phones and tablets': 'phone mobile cellphone smartphone tablet ipad android iphone',
  electronics: 'gadget computer laptop television tv camera audio',
  'home furniture and appliances': 'furniture sofa couch appliance fridge refrigerator homeware',
  fashion: 'clothes clothing apparel shoes footwear wear',
  'beauty and personal care': 'cosmetics makeup skincare skin haircare salon',
  services: 'professional help expertise provider',
  'repair and construction': 'repair repairs renovation building plumbing electrician handyman',
  'commercial equipment and tools': 'machinery industrial equipment tools hardware',
  'leisure and activities': 'recreation sports hobbies entertainment events',
  'babies and kids': 'baby children kids toys infant',
  'foods agriculture and farming': 'food groceries agriculture farm farming crops livestock produce',
  'animal and pets': 'animals pet pets dog dogs cat cats livestock',
  jobs: 'employment career careers vacancy vacancies hiring',
  'seeking work cvs': 'job seeker resume cv curriculum vitae work employment',
  'business and industry': 'wholesale manufacturing factory office business supplies',
}

const CATEGORY_GLYPHS = [
  { terms: ['vehicle', 'car', 'auto'], glyph: '🚗' },
  { terms: ['property', 'real estate', 'house'], glyph: '🏠' },
  { terms: ['phone', 'tablet', 'mobile'], glyph: '📱' },
  { terms: ['electronics', 'computer', 'laptop'], glyph: '💻' },
  { terms: ['furniture', 'appliance', 'home'], glyph: '🛋️' },
  { terms: ['fashion', 'clothing', 'apparel'], glyph: '👕' },
  { terms: ['beauty', 'cosmetic', 'skincare'], glyph: '✨' },
  { terms: ['service'], glyph: '🧰' },
  { terms: ['repair', 'construction', 'building'], glyph: '🛠️' },
  { terms: ['commercial', 'equipment', 'tool'], glyph: '⚙️' },
  { terms: ['leisure', 'activity', 'sport'], glyph: '🎯' },
  { terms: ['baby', 'babies', 'kid', 'children'], glyph: '🧸' },
  { terms: ['food', 'agriculture', 'farm'], glyph: '🌾' },
  { terms: ['animal', 'pet'], glyph: '🐾' },
  { terms: ['job', 'employment', 'work', 'cv'], glyph: '💼' },
  { terms: ['business', 'industry'], glyph: '🏭' },
]

const GLYPH_BY_ICON = {
  car: '🚗',
  house: '🏠',
  home: '🏠',
  smartphone: '📱',
  mobile: '📱',
  laptop: '💻',
  computer: '💻',
  sofa: '🛋️',
  shirt: '👕',
  tools: '🛠️',
  wheat: '🌾',
  pets: '🐾',
  briefcase: '💼',
}

const STOP_WORDS = new Set(['and', 'for', 'the', 'of', 'to', 'in'])

function normalize(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function editDistance(left, right) {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index)
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    let diagonal = previous[0]
    previous[0] = leftIndex
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const above = previous[rightIndex]
      previous[rightIndex] = Math.min(
        previous[rightIndex] + 1,
        previous[rightIndex - 1] + 1,
        diagonal + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1),
      )
      diagonal = above
    }
  }
  return previous[right.length]
}

function tokenMatches(queryToken, categoryToken) {
  if (
    categoryToken === queryToken
    || categoryToken === `${queryToken}s`
    || queryToken === `${categoryToken}s`
  ) return true
  if (queryToken.length < 4 || categoryToken.length < 4) return false
  if (categoryToken.startsWith(queryToken) || queryToken.startsWith(categoryToken)) return true
  if (categoryToken.includes(queryToken) || queryToken.includes(categoryToken)) return true
  const allowedDistance = queryToken.length >= 8 ? 2 : 1
  return editDistance(queryToken, categoryToken) <= allowedDistance
}

function getCategoryTerms(category, categoriesById, categoryPath) {
  const terms = [categoryPath]
  const visited = new Set()
  let current = category
  while (current && !visited.has(String(current.id))) {
    visited.add(String(current.id))
    terms.push(current.name, current.slug, current.description)
    terms.push(CATEGORY_ALIASES[normalize(current.name)] ?? '')
    current = current.parent == null ? null : categoriesById.get(String(current.parent))
  }
  return normalize(terms.join(' '))
}

function scoreCategory(query, category, categoriesById, categoryPath) {
  const normalizedQuery = normalize(query)
  if (!normalizedQuery) return 0
  const terms = getCategoryTerms(category, categoriesById, categoryPath)
  if (` ${terms} `.includes(` ${normalizedQuery} `)) return 100

  const categoryTokens = [...new Set(terms.split(' ').filter(Boolean))]
  const queryTokens = normalize(query).split(' ').filter((token) => !STOP_WORDS.has(token))
  if (queryTokens.length === 0) return 0

  let score = 0
  for (const queryToken of queryTokens) {
    const matchedToken = categoryTokens.find((categoryToken) => tokenMatches(queryToken, categoryToken))
    if (!matchedToken) return 0
    score += matchedToken === queryToken ? 12 : matchedToken.startsWith(queryToken) ? 8 : 4
  }
  return score
}

function glyphFor(category, categoriesById) {
  if (category.icon && !/^[a-z0-9 _-]+$/i.test(category.icon)) return category.icon

  const iconKey = normalize(category.icon)
  if (GLYPH_BY_ICON[iconKey]) return GLYPH_BY_ICON[iconKey]

  const terms = []
  const visited = new Set()
  let current = category
  while (current && !visited.has(String(current.id))) {
    visited.add(String(current.id))
    terms.unshift(`${current.name} ${current.slug}`)
    current = current.parent == null ? null : categoriesById.get(String(current.parent))
  }
  const categoryText = normalize(terms.join(' '))
  return CATEGORY_GLYPHS.find(({ terms: matches }) => (
    matches.some((term) => categoryText.includes(normalize(term)))
  ))?.glyph ?? '🏷️'
}

function CategoryButton({
  category,
  categories,
  categoriesById,
  countById,
  depth,
  selectedCategoryId,
  onSelect,
}) {
  const count = countById.get(String(category.id)) ?? 0
  return (
    <button
      type="button"
      className={`ex-category-select${String(category.id) === String(selectedCategoryId) ? ' ex-category-select--active' : ''}`}
      onClick={() => onSelect(category.id)}
      aria-pressed={String(category.id) === String(selectedCategoryId)}
    >
      <span className={`ex-category-icon${depth ? ' ex-category-icon--small' : ''}`}>
        {category.image_url ? (
          <img
            src={category.image_url}
            alt=""
            loading="lazy"
            onError={(event) => { event.currentTarget.hidden = true }}
          />
        ) : glyphFor(category, categoriesById)}
      </span>
      <span className="ex-category-copy">
        <strong>{category.name}</strong>
        {category.description && <small>{category.description}</small>}
        {depth > 0 && <span className="ex-category-path">{getCategoryPath(category, categories)}</span>}
      </span>
      {count > 0 && (
        <span className="ex-category-count">
          {count} {count === 1 ? 'demand' : 'demands'}
        </span>
      )}
    </button>
  )
}

function CategoryTreeNode({
  category,
  categories,
  categoriesById,
  childrenByParent,
  countById,
  depth,
  expandedIds,
  selectedCategoryId,
  onSelect,
  onToggle,
}) {
  const children = childrenByParent.get(String(category.id)) ?? []
  const expanded = expandedIds.has(String(category.id))
  return (
    <div className={`ex-category-node${depth === 0 ? ' ex-category-root' : ''}`} data-category-root={depth === 0 ? '' : undefined}>
      <div className="ex-category-node-row">
        <CategoryButton
          category={category}
          categories={categories}
          categoriesById={categoriesById}
          countById={countById}
          depth={depth}
          selectedCategoryId={selectedCategoryId}
          onSelect={onSelect}
        />
        {children.length > 0 && (
          <button
            type="button"
            className="ex-category-expand"
            aria-label={`${expanded ? 'Hide' : 'Show'} subcategories for ${category.name}`}
            aria-expanded={expanded}
            onClick={() => onToggle(category.id)}
          >
            <ChevronDown size={16} className={expanded ? 'ex-category-expand--open' : ''} />
          </button>
        )}
      </div>
      {expanded && children.length > 0 && (
        <div className="ex-category-children">
          {children.map((child) => (
            <CategoryTreeNode
              key={child.id}
              category={child}
              categories={categories}
              categoriesById={categoriesById}
              childrenByParent={childrenByParent}
              countById={countById}
              depth={depth + 1}
              expandedIds={expandedIds}
              selectedCategoryId={selectedCategoryId}
              onSelect={onSelect}
              onToggle={onToggle}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export default function CategoryExplorer({
  categories,
  popularCategories = [],
  selectedCategoryId,
  onSelectCategory,
  loading = false,
  error = null,
  onRetry,
}) {
  const [query, setQuery] = useState('')
  const [expandedIds, setExpandedIds] = useState(() => new Set())

  const categoriesById = useMemo(
    () => new Map(categories.map((category) => [String(category.id), category])),
    [categories],
  )
  const childrenByParent = useMemo(() => {
    const children = new Map()
    for (const category of categories) {
      if (category.parent == null || !categoriesById.has(String(category.parent))) continue
      const parentId = String(category.parent)
      children.set(parentId, [...(children.get(parentId) ?? []), category])
    }
    for (const entries of children.values()) {
      entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
    }
    return children
  }, [categories, categoriesById])

  const countById = useMemo(
    () => new Map(popularCategories.map((category) => [String(category.id), category.count ?? 0])),
    [popularCategories],
  )
  const alphabeticalCategories = useMemo(
    () => [...categories].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
    [categories],
  )
  const rootCategories = alphabeticalCategories.filter(
    (category) => category.parent == null || !categoriesById.has(String(category.parent)),
  )
  const popular = [...categories]
    .map((category) => ({ ...category, count: countById.get(String(category.id)) ?? 0 }))
    .filter((category) => category.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
    .slice(0, 6)

  const suggestions = useMemo(() => {
    if (!query.trim()) return []
    return alphabeticalCategories
      .map((category) => ({
        category,
        score: scoreCategory(query, category, categoriesById, getCategoryPath(category, categories)),
      }))
      .filter((item) => item.score > 0)
      .sort((a, b) => (
        b.score - a.score
        || (countById.get(String(b.category.id)) ?? 0) - (countById.get(String(a.category.id)) ?? 0)
        || a.category.name.localeCompare(b.category.name, undefined, { sensitivity: 'base' })
      ))
      .slice(0, 8)
  }, [query, alphabeticalCategories, categories, categoriesById, countById])

  const selectCategory = (categoryId) => {
    setQuery('')
    onSelectCategory(categoryId)
  }

  const toggleCategory = (categoryId) => {
    setExpandedIds((current) => {
      const next = new Set(current)
      const key = String(categoryId)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  return (
    <section className="ex-category-explorer" aria-labelledby="ex-category-heading">
      <div className="ex-category-heading">
        <div>
          <h3 id="ex-category-heading">Browse categories</h3>
          <p>Search by name, common term, or a close spelling; or browse departments alphabetically.</p>
        </div>
        <label className="ex-category-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Try “mobile”, “sofa”, or “vehcle”"
            aria-label="Search categories"
            aria-autocomplete="list"
            aria-expanded={Boolean(query.trim() && suggestions.length > 0)}
          />
          {query && (
            <button type="button" aria-label="Clear category search" onClick={() => setQuery('')}>
              <X size={15} />
            </button>
          )}
        </label>
      </div>

      {query.trim() && (
        suggestions.length > 0 ? (
          <div className="ex-category-suggestions" role="listbox" aria-label="Category suggestions">
            {suggestions.map(({ category }) => (
              <button
                type="button"
                role="option"
                aria-selected={String(category.id) === String(selectedCategoryId)}
                key={category.id}
                onClick={() => selectCategory(category.id)}
              >
                <span className="ex-category-icon">{glyphFor(category, categoriesById)}</span>
                <span className="ex-category-suggestion-copy">
                  <strong>{category.name}</strong>
                  <small>{getCategoryPath(category, categories)}</small>
                  {category.description && <small>{category.description}</small>}
                </span>
                {(countById.get(String(category.id)) ?? 0) > 0 && (
                  <span className="ex-category-count">{countById.get(String(category.id))} demands</span>
                )}
              </button>
            ))}
          </div>
        ) : (
          <p className="ex-category-no-results" role="status">No category matches that search yet.</p>
        )
      )}

      {error && (
        <div className="ex-category-error" role="alert">
          <span>{error}</span>
          {onRetry && <button type="button" onClick={onRetry}>Retry</button>}
        </div>
      )}
      {loading && categories.length === 0 && <p className="ex-category-loading">Loading categories…</p>}

      {popular.length > 0 && (
        <div className="ex-category-section">
          <h4>Popular categories</h4>
          <div className="ex-category-popular-grid">
            {popular.map((category) => (
              <CategoryButton
                key={category.id}
                category={category}
                categories={categories}
                categoriesById={categoriesById}
                countById={countById}
                depth={0}
                selectedCategoryId={selectedCategoryId}
                onSelect={selectCategory}
              />
            ))}
          </div>
        </div>
      )}

      <div className="ex-category-section">
        <h4>All categories A–Z</h4>
        {rootCategories.length > 0 ? (
          <div className="ex-category-root-grid">
            {rootCategories.map((category) => (
              <CategoryTreeNode
                key={category.id}
                category={category}
                categories={categories}
                categoriesById={categoriesById}
                childrenByParent={childrenByParent}
                countById={countById}
                depth={0}
                expandedIds={expandedIds}
                selectedCategoryId={selectedCategoryId}
                onSelect={selectCategory}
                onToggle={toggleCategory}
              />
            ))}
          </div>
        ) : !loading ? (
          <p className="ex-category-no-results">No categories are available right now.</p>
        ) : null}
      </div>
    </section>
  )
}
