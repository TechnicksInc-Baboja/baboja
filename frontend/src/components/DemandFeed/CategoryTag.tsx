import type { FC } from 'react'

interface CategoryTagProps {
  category: string
}

const CATEGORY_STYLE: Record<string, { bg: string; color: string }> = {
  'Office Furniture': { bg: '#F0FDF4', color: '#16a34a' },
  'Electronics': { bg: '#EFF6FF', color: '#2563eb' },
  'Industrial Supplies': { bg: '#FFFBEB', color: '#d97706' },
  'Printing & Stationery': { bg: '#FAF5FF', color: '#7c3aed' },
}

const CategoryTag: FC<CategoryTagProps> = ({ category }) => {
  const style = CATEGORY_STYLE[category] ?? { bg: '#F1F5F9', color: '#475569' }

  return (
    <span
      className="df-category-tag"
      style={{ background: style.bg, color: style.color }}
    >
      {category}
    </span>
  )
}

export default CategoryTag
