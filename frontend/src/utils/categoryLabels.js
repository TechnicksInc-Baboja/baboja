export function getCategoryPath(category, categories) {
  const categoriesById = new Map(categories.map((item) => [String(item.id), item]))
  const path = []
  const visited = new Set()
  let current = category

  while (current && !visited.has(String(current.id))) {
    visited.add(String(current.id))
    path.unshift(current.name)
    current = current.parent ? categoriesById.get(String(current.parent)) : null
  }

  return path.join(' / ')
}
