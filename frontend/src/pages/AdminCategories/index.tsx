import { useState, useEffect, useCallback } from 'react'
import { Plus, Edit2, Trash2, X, Search, Download } from 'lucide-react'
import { categoryService } from '../../services/categoryService'
import Pagination from '../../components/Pagination'
import { PAGE_SIZE } from '../../utils/constants'
import CategoryAttributeEditor from './CategoryAttributeEditor'
import './AdminCategories.css'

interface Category {
  id: number
  name: string
  slug: string
  parent: number | null
  parent_name?: string
  description: string
  display_order: number
  icon: string
  image_url: string
  is_active: boolean
  created_at: string
  updated_at: string
}

const EMPTY_FORM = { name: '', slug: '', parent: '', description: '', display_order: 0, icon: '', image_url: '', is_active: true }

export default function AdminCategories() {
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const [showModal, setShowModal] = useState(false)
  const [editing, setEditing] = useState<Category | null>(null)
  const [parentCategoryOnly, setParentCategoryOnly] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Category | null>(null)
  const [exportingCat, setExportingCat] = useState(false)

  const handleExportCat = async (format: 'csv' | 'json') => {
    setExportingCat(true)
    try {
      const data = filtered.map(c => ({ id: c.id, name: c.name, slug: c.slug, parent: c.parent_name ?? '', description: c.description, display_order: c.display_order, icon: c.icon, image_url: c.image_url, is_active: c.is_active, created_at: c.created_at }))
      if (format === 'json') {
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url; a.download = `categories_${new Date().toISOString().slice(0, 10)}.json`
        a.click(); URL.revokeObjectURL(url)
      } else {
        const headers = ['ID', 'Name', 'Slug', 'Parent', 'Description', 'Order', 'Icon', 'Image URL', 'Active', 'Created']
        const rows = data.map(r => [r.id, r.name, r.slug, r.parent, r.description ?? '', r.display_order, r.icon, r.image_url, r.is_active ? 'Yes' : 'No', r.created_at].map(v => String(v).replace(/,/g, ' ')).join(','))
        const csv = headers.join(',') + '\n' + rows.join('\n')
        const blob = new Blob([csv], { type: 'text/csv' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url; a.download = `categories_${new Date().toISOString().slice(0, 10)}.csv`
        a.click(); URL.revokeObjectURL(url)
      }
    } catch { /* client-side only, unlikely to fail */ }
    finally { setExportingCat(false) }
  }

  const fetch = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res: any = await categoryService.list()
      setCategories(Array.isArray(res) ? res : (res.results ?? []))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load categories')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetch() }, [fetch])

  const filtered = search
    ? categories.filter(c => c.name.toLowerCase().includes(search.toLowerCase()) || c.slug.toLowerCase().includes(search.toLowerCase()))
    : categories
  const totalPages = Math.ceil(filtered.length / PAGE_SIZE)
  const paginatedCategories = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  useEffect(() => {
    if (totalPages > 0 && currentPage > totalPages) setCurrentPage(totalPages)
  }, [currentPage, totalPages])

  const openCreate = () => {
    setEditing(null)
    setParentCategoryOnly(false)
    setForm(EMPTY_FORM)
    setShowModal(true)
  }

  const openCreateParent = () => {
    setEditing(null)
    setParentCategoryOnly(true)
    const nextDisplayOrder = categories
      .filter(category => !category.parent)
      .reduce((maxOrder, category) => Math.max(maxOrder, category.display_order ?? 0), -1) + 1
    setForm({ ...EMPTY_FORM, display_order: nextDisplayOrder })
    setShowModal(true)
  }

  const openEdit = (cat: Category) => {
    setEditing(cat)
    setParentCategoryOnly(false)
    setForm({
      name: cat.name,
      slug: cat.slug,
      parent: cat.parent ? String(cat.parent) : '',
      description: cat.description,
      display_order: cat.display_order ?? 0,
      icon: cat.icon ?? '',
      image_url: cat.image_url ?? '',
      is_active: cat.is_active,
    })
    setShowModal(true)
  }

  const handleSave = async () => {
    setSaving(true)
    setError(null)
    try {
      const payload = {
        ...form,
        parent: form.parent ? Number(form.parent) : null,
        display_order: Number(form.display_order) || 0,
      }
      if (editing) {
        await categoryService.update(editing.slug, payload)
      } else {
        await categoryService.create(payload)
      }
      setShowModal(false)
      setParentCategoryOnly(false)
      setCurrentPage(1)
      fetch()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save category')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    try {
      await categoryService.delete(deleteTarget.slug)
      setDeleteTarget(null)
      setCurrentPage(1)
      fetch()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to delete category')
    }
  }

  return (
    <div className="ad-cat-container">
      <div className="ad-cat-header">
        <div className="ad-cat-header-content">
          <div className="ad-cat-header-left">
            <h1>Categories</h1>
            <p>{categories.length} total categories</p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 }}>
            <button className="ad-cat-create-btn" onClick={openCreateParent}>
              <Plus size={16} strokeWidth={2} /> New Parent Category
            </button>
            <button className="ad-cat-create-btn" onClick={openCreate}>
              <Plus size={16} strokeWidth={2} /> New Category
            </button>
          </div>
        </div>
      </div>

      {error && <div className="ad-cat-alert ad-cat-alert-error">{error}</div>}

      <div className="ad-cat-toolbar">
        <div className="ad-cat-search-wrap">
          <Search size={16} className="ad-cat-search-icon" />
          <input
            className="ad-cat-search"
            placeholder="Search categories…"
            value={search}
            onChange={e => {
              setSearch(e.target.value)
              setCurrentPage(1)
            }}
          />
        </div>
        <div style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>
          <button className="ad-cat-toolbar-btn" onClick={() => handleExportCat('csv')} disabled={exportingCat}>
            <Download size={14} /> CSV
          </button>
          <button className="ad-cat-toolbar-btn" onClick={() => handleExportCat('json')} disabled={exportingCat}>
            <Download size={14} /> JSON
          </button>
        </div>
      </div>

      <div className="ad-cat-table-wrap">
        <table className="ad-cat-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Slug</th>
              <th>Parent</th>
              <th>Description</th>
              <th>Active</th>
              <th>Created</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7} className="ad-cat-empty">Loading…</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={7} className="ad-cat-empty">No categories found</td></tr>
            ) : paginatedCategories.map(cat => (
              <tr key={cat.id}>
                <td className="ad-cat-name-cell">{cat.name}</td>
                <td className="ad-cat-slug">{cat.slug}</td>
                <td>{cat.parent_name || '—'}</td>
                <td className="ad-cat-desc">{cat.description || '—'}</td>
                <td><span className={`ad-cat-badge${cat.is_active ? ' ad-cat-badge--active' : ' ad-cat-badge--inactive'}`}>{cat.is_active ? 'Active' : 'Inactive'}</span></td>
                <td className="ad-cat-date">{new Date(cat.created_at).toLocaleDateString()}</td>
                <td className="ad-cat-actions">
                  <button className="ad-cat-action-btn" onClick={() => openEdit(cat)} title="Edit"><Edit2 size={14} /></button>
                  <button className="ad-cat-action-btn ad-cat-action-btn--danger" onClick={() => setDeleteTarget(cat)} title="Delete"><Trash2 size={14} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Pagination
        currentPage={currentPage}
        totalPages={totalPages}
        totalCount={filtered.length}
        pageSize={PAGE_SIZE}
        loading={loading}
        onPageChange={setCurrentPage}
      />

      {showModal && (
        <div className="ad-cat-overlay" onClick={() => setShowModal(false)}>
          <div className="ad-cat-modal" onClick={e => e.stopPropagation()}>
            <div className="ad-cat-modal-header">
              <h2>{editing ? 'Edit Category' : parentCategoryOnly ? 'New Parent Category' : 'New Category'}</h2>
              <button className="ad-cat-modal-close" onClick={() => setShowModal(false)}><X size={18} /></button>
            </div>
            <div className="ad-cat-modal-body">
              <label className="ad-cat-modal-label">Name</label>
              <input className="ad-cat-modal-input" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value, slug: editing ? f.slug : e.target.value.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') }))} placeholder="Category name" />
              <label className="ad-cat-modal-label">Slug</label>
              <input className="ad-cat-modal-input" value={form.slug} onChange={e => setForm(f => ({ ...f, slug: e.target.value }))} placeholder="category-slug" disabled={!!editing} />
              <label className="ad-cat-modal-label">Parent category</label>
              <select className="ad-cat-modal-input" value={form.parent} onChange={e => setForm(f => ({ ...f, parent: e.target.value }))} disabled={parentCategoryOnly}>
                <option value="">Top-level department</option>
                {categories.filter(category => category.id !== editing?.id).map(category => (
                  <option key={category.id} value={category.id}>
                    {category.parent_name ? `${category.parent_name} / ` : ''}{category.name}
                  </option>
                ))}
              </select>
              <label className="ad-cat-modal-label">Description</label>
              <textarea className="ad-cat-modal-textarea" value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} placeholder="Optional description" rows={3} />
              <label className="ad-cat-modal-label">Display order</label>
              <input className="ad-cat-modal-input" type="number" min="0" value={form.display_order} onChange={e => setForm(f => ({ ...f, display_order: Number(e.target.value) }))} />
              <label className="ad-cat-modal-label">Icon name</label>
              <input className="ad-cat-modal-input" value={form.icon} onChange={e => setForm(f => ({ ...f, icon: e.target.value }))} placeholder="Optional icon identifier" />
              <label className="ad-cat-modal-label">Image URL</label>
              <input className="ad-cat-modal-input" type="url" value={form.image_url} onChange={e => setForm(f => ({ ...f, image_url: e.target.value }))} placeholder="https://…" />
              <label className="ad-cat-modal-check">
                <input type="checkbox" checked={form.is_active} onChange={e => setForm(f => ({ ...f, is_active: e.target.checked }))} />
                Active
              </label>
              {editing && <CategoryAttributeEditor slug={editing.slug} />}
            </div>
            <div className="ad-cat-modal-footer">
              <button className="ad-cat-modal-btn ad-cat-modal-btn--cancel" onClick={() => setShowModal(false)}>Cancel</button>
              <button className="ad-cat-modal-btn ad-cat-modal-btn--save" onClick={handleSave} disabled={saving || !form.name || !form.slug}>
                {saving ? 'Saving…' : editing ? 'Update' : 'Create'}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="ad-cat-overlay" onClick={() => setDeleteTarget(null)}>
          <div className="ad-cat-modal ad-cat-modal--sm" onClick={e => e.stopPropagation()}>
            <div className="ad-cat-modal-header">
              <h2>Delete Category</h2>
              <button className="ad-cat-modal-close" onClick={() => setDeleteTarget(null)}><X size={18} /></button>
            </div>
            <div className="ad-cat-modal-body">
              <p>Delete "<strong>{deleteTarget.name}</strong>"? Referenced categories will be deactivated instead, and categories with children cannot be deleted.</p>
            </div>
            <div className="ad-cat-modal-footer">
              <button className="ad-cat-modal-btn ad-cat-modal-btn--cancel" onClick={() => setDeleteTarget(null)}>Cancel</button>
              <button className="ad-cat-modal-btn ad-cat-modal-btn--danger" onClick={handleDelete}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
