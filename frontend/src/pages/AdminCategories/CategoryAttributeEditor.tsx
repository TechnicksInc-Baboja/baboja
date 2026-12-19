import { useCallback, useEffect, useState } from 'react'
import { Edit2, Plus, Trash2 } from 'lucide-react'
import { categoryService } from '../../services/categoryService'

interface CategoryAttribute {
  id: number
  name: string
  key: string
  data_type: string
  options: string[]
  help_text: string
  is_required: boolean
  inherit_to_children: boolean
  is_active: boolean
  display_order: number
}

interface Props {
  slug: string
}

const EMPTY_FORM = {
  name: '',
  key: '',
  data_type: 'text',
  options: '',
  help_text: '',
  is_required: false,
  inherit_to_children: false,
  is_active: true,
  display_order: 0,
}

export default function CategoryAttributeEditor({ slug }: Props) {
  const [attributes, setAttributes] = useState<CategoryAttribute[]>([])
  const [form, setForm] = useState(EMPTY_FORM)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response: any = await categoryService.listAttributes(slug)
      setAttributes(Array.isArray(response) ? response : (response.results ?? []))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load category attributes')
    } finally {
      setLoading(false)
    }
  }, [slug])

  useEffect(() => { load() }, [load])

  const reset = () => {
    setForm(EMPTY_FORM)
    setEditingId(null)
  }

  const save = async () => {
    const key = form.key || form.name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    const payload = {
      ...form,
      key,
      options: ['select', 'multiselect'].includes(form.data_type)
        ? form.options.split(',').map((option) => option.trim()).filter(Boolean)
        : [],
      display_order: form.display_order,
    }
    setSaving(true)
    setError(null)
    try {
      if (editingId) {
        await categoryService.updateAttribute(slug, editingId, payload)
      } else {
        await categoryService.createAttribute(slug, payload)
      }
      reset()
      await load()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save category attribute')
    } finally {
      setSaving(false)
    }
  }

  const edit = (attribute: CategoryAttribute) => {
    setEditingId(attribute.id)
    setForm({
      name: attribute.name,
      key: attribute.key,
      data_type: attribute.data_type,
      options: (attribute.options ?? []).join(', '),
      help_text: attribute.help_text,
      is_required: attribute.is_required,
      inherit_to_children: attribute.inherit_to_children,
      is_active: attribute.is_active,
      display_order: attribute.display_order,
    })
  }

  const remove = async (attribute: CategoryAttribute) => {
    setError(null)
    try {
      await categoryService.deleteAttribute(slug, attribute.id)
      await load()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to deactivate category attribute')
    }
  }

  return (
    <section className="ad-cat-attributes">
      <h3>Dynamic requirements</h3>
      {error && <div className="ad-cat-alert ad-cat-alert-error">{error}</div>}
      {loading ? <p className="ad-cat-attribute-empty">Loading attributes…</p> : (
        <div className="ad-cat-attribute-list">
          {attributes.map((attribute) => (
            <div className="ad-cat-attribute-item" key={attribute.id}>
              <span>
                <strong>{attribute.name}</strong>
                <small>{attribute.key} · {attribute.data_type}{attribute.inherit_to_children ? ' · inherited' : ''}{!attribute.is_active ? ' · inactive' : ''}</small>
              </span>
              <span className="ad-cat-actions">
                <button className="ad-cat-action-btn" type="button" onClick={() => edit(attribute)} title="Edit attribute">
                  <Edit2 size={14} />
                </button>
                {attribute.is_active && (
                  <button className="ad-cat-action-btn ad-cat-action-btn--danger" type="button" onClick={() => remove(attribute)} title="Deactivate attribute">
                    <Trash2 size={14} />
                  </button>
                )}
              </span>
            </div>
          ))}
          {!attributes.length && <p className="ad-cat-attribute-empty">No attributes defined for this category.</p>}
        </div>
      )}
      <label className="ad-cat-modal-label">Attribute name</label>
      <input
        className="ad-cat-modal-input"
        value={form.name}
        onChange={(event) => {
          const name = event.target.value
          setForm((current) => ({
            ...current,
            name,
            key: editingId ? current.key : name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
          }))
        }}
        placeholder="e.g. Screen size"
      />
      <label className="ad-cat-modal-label">Key</label>
      <input className="ad-cat-modal-input" value={form.key} onChange={(event) => setForm((current) => ({ ...current, key: event.target.value }))} />
      <label className="ad-cat-modal-label">Input type</label>
      <select className="ad-cat-modal-input" value={form.data_type} onChange={(event) => setForm((current) => ({ ...current, data_type: event.target.value }))}>
        <option value="text">Text</option>
        <option value="number">Number</option>
        <option value="boolean">Yes / No</option>
        <option value="select">Single choice</option>
        <option value="multiselect">Multiple choice</option>
      </select>
      {['select', 'multiselect'].includes(form.data_type) && (
        <>
          <label className="ad-cat-modal-label">Options (comma-separated)</label>
          <input className="ad-cat-modal-input" value={form.options} onChange={(event) => setForm((current) => ({ ...current, options: event.target.value }))} placeholder="New, Used, Refurbished" />
        </>
      )}
      <label className="ad-cat-modal-label">Help text</label>
      <input className="ad-cat-modal-input" value={form.help_text} onChange={(event) => setForm((current) => ({ ...current, help_text: event.target.value }))} />
      <label className="ad-cat-modal-label">Display order</label>
      <input className="ad-cat-modal-input" type="number" min="0" value={form.display_order} onChange={(event) => setForm((current) => ({ ...current, display_order: Number(event.target.value) }))} />
      <label className="ad-cat-modal-check">
        <input type="checkbox" checked={form.is_required} onChange={(event) => setForm((current) => ({ ...current, is_required: event.target.checked }))} />
        Required
      </label>
      <label className="ad-cat-modal-check">
        <input type="checkbox" checked={form.inherit_to_children} onChange={(event) => setForm((current) => ({ ...current, inherit_to_children: event.target.checked }))} />
        Inherit to descendant categories
      </label>
      {editingId && (
        <label className="ad-cat-modal-check">
          <input type="checkbox" checked={form.is_active} onChange={(event) => setForm((current) => ({ ...current, is_active: event.target.checked }))} />
          Active
        </label>
      )}
      <div className="ad-cat-attribute-actions">
        {editingId && <button className="ad-cat-modal-btn ad-cat-modal-btn--cancel" type="button" onClick={reset}>Cancel edit</button>}
        <button className="ad-cat-modal-btn ad-cat-modal-btn--save" type="button" onClick={save} disabled={saving || !form.name.trim() || !form.key.trim()}>
          <Plus size={14} /> {saving ? 'Saving…' : editingId ? 'Update attribute' : 'Add attribute'}
        </button>
      </div>
    </section>
  )
}
