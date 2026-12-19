import { useEffect, useState } from 'react'
import { Save, Plus, Trash2 } from 'lucide-react'
import { authService } from '../../services'
import { categoryService } from '../../services/categoryService'

const AVAILABILITY_STATES = [
  { value: 'available',        label: 'Available',        help: 'Receiving matching opportunities normally.' },
  { value: 'limited_capacity', label: 'Limited Capacity', help: 'Only opportunities that fit your remaining capacity.' },
  { value: 'busy',             label: 'Busy',             help: 'Not receiving new matching opportunities right now.' },
  { value: 'unavailable',      label: 'Unavailable',      help: 'Excluded from new matching until you switch back.' },
]

const EMPTY_CAPACITY = {
  category_id: '', max_supply_qty: '', min_order_qty: '',
  available_qty: '', supports_partial_fulfilment: false,
  estimated_fulfilment_days: '',
}

export default function SupplierProfileSection({ profile, onSaved }) {
  const [form, setForm] = useState(() => ({
    availability: profile?.availability ?? 'available',
    specializations: profile?.specializations?.map(p => p.id ?? p) ?? [],
    secondary_categories: profile?.secondary_categories?.map(p => p.id ?? p) ?? [],
    product_specializations: profile?.product_specializations ?? '',
    service_specializations: profile?.service_specializations ?? '',
    customisation_options: profile?.customisation_options ?? '',
    brands_supplied: profile?.brands_supplied ?? '',
    operating_state: profile?.operating_state ?? '',
    operating_city: profile?.operating_city ?? '',
    service_area: profile?.service_area ?? '',
    states_served: profile?.states_served ?? '',
    cities_served: profile?.cities_served ?? '',
    delivery_coverage: profile?.delivery_coverage ?? '',
    supports_nationwide: profile?.supports_nationwide ?? false,
    max_concurrent_orders: profile?.max_concurrent_orders ?? '',
  }))
  const [capacities, setCapacities] = useState(() =>
    (profile?.capacities ?? []).map(c => ({ ...c })))
  const [removedIds, setRemovedIds] = useState([])
  const [newCapacity, setNewCapacity] = useState({ ...EMPTY_CAPACITY })
  const [categories, setCategories] = useState([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const field = (name) => (e) => {
    const value = e?.target?.type === 'checkbox' ? e.target.checked : e.target.value
    setForm(prev => ({ ...prev, [name]: value }))
  }

  // category names for chips/capacity rows (fetched once)
  useEffect(() => {
    let alive = true
    categoryService.list().then(res => {
      if (!alive) return
      setCategories(Array.isArray(res) ? res : (res?.results ?? []))
    }).catch(() => { })
    return () => { alive = false }
  }, [])
  const categoryName = (id) => categories.find(c => c.id === Number(id))?.name ?? `Category #${id}`

  const toggleSpecialization = (name, id) => {
    setForm(prev => {
      const ids = new Set(prev[name])
      if (ids.has(id)) ids.delete(id)
      else ids.add(id)
      return { ...prev, [name]: [...ids] }
    })
  }

  const addObjectCapacity = () => {
    if (!newCapacity.category_id) return
    setCapacities(prev => [...prev, {
      category_id: Number(newCapacity.category_id),
      max_supply_qty: newCapacity.max_supply_qty || null,
      min_order_qty: newCapacity.min_order_qty || null,
      available_qty: newCapacity.available_qty || null,
      supports_partial_fulfilment: newCapacity.supports_partial_fulfilment,
      estimated_fulfilment_days: newCapacity.estimated_fulfilment_days || null,
    }])
    setRemovedIds(prev => prev.filter(id => id !== Number(newCapacity.category_id)))
    setNewCapacity({ ...EMPTY_CAPACITY })
  }

  const removeCapacityRow = (categoryId) => {
    setCapacities(prev => prev.filter(c => c.category_id !== categoryId))
    setRemovedIds(prev => [...prev, categoryId])
  }

  const handleSave = async () => {
    setSaving(true)
    setError(null)
    try {
      const payload = {
        ...form,
        max_concurrent_orders: form.max_concurrent_orders ? Number(form.max_concurrent_orders) : null,
        category_capacities: capacities.map(c => ({
          category_id: Number(c.category_id),
          max_supply_qty: c.max_supply_qty !== null && c.max_supply_qty !== '' ? Number(c.max_supply_qty) : null,
          min_order_qty: c.min_order_qty !== null && c.min_order_qty !== '' ? Number(c.min_order_qty) : null,
          available_qty: c.available_qty !== null && c.available_qty !== '' ? Number(c.available_qty) : null,
          supports_partial_fulfilment: !!c.supports_partial_fulfilment,
          estimated_fulfilment_days: c.estimated_fulfilment_days !== null && c.estimated_fulfilment_days !== '' ? Number(c.estimated_fulfilment_days) : null,
        })),
        remove_category_capacities: removedIds,
      }
      await authService.updateSellerProfile(payload)
      onSaved?.()
    } catch (err) {
      const detail = err?.response?.data ?? err?.message
      setError(typeof detail === 'string' ? detail : 'Please check your inputs and try again.')
    } finally {
      setSaving(false)
    }
  }

  const usedCategoryIds = new Set(capacities.map(c => Number(c.category_id)))
  const availCategories = categories.filter(c => !usedCategoryIds.has(c.id))

  return (
    <>
      {/* ── Availability ── */}
      <h3 className="pf-section-title" style={{ marginTop: 8 }}>Availability</h3>
      <div className="pf-avail-options">
        {AVAILABILITY_STATES.map(s => (
          <button
            key={s.value}
            type="button"
            className={`pf-avail-option${form.availability === s.value ? ' pf-avail-option--on' : ''}`}
            onClick={() => setForm(prev => ({ ...prev, availability: s.value }))}
          >
            <span className="pf-avail-option-label">{s.label}</span>
            <span className="pf-avail-option-help">{s.help}</span>
          </button>
        ))}
      </div>

      {/* ── Specialisation ── */}
      <h3 className="pf-section-title" style={{ marginTop: 20 }}>Specialisation</h3>
      <div className="pf-field">
        <span className="pf-field-label">Primary Categories</span>
        <div className="pf-chiprow" role="group" aria-label="Primary Categories">
          {categories.map(c => (
            <button
              key={c.id} type="button"
              className={`pf-chip${form.specializations.includes(c.id) ? ' pf-chip--on' : ''}`}
              onClick={() => toggleSpecialization('specializations', c.id)}
            >{c.name}</button>
          ))}
          {!categories.length && <span className="pf-cap-hint">Loading categories…</span>}
        </div>
      </div>
      <div className="pf-field">
        <span className="pf-field-label">Secondary Categories</span>
        <div className="pf-chiprow pf-chiprow--tall" role="group" aria-label="Secondary Categories">
          {categories.map(c => (
            <button
              key={c.id} type="button"
              className={`pf-chip${form.secondary_categories.includes(c.id) ? ' pf-chip--on' : ''}`}
              onClick={() => toggleSpecialization('secondary_categories', c.id)}
            >{c.name}</button>
          ))}
        </div>
      </div>
      <div className="pf-field">
        <label className="pf-field-label" htmlFor="sp-product-specs">Product Specialisations</label>
        <input className="pf-input" id="sp-product-specs" value={form.product_specializations} onChange={field('product_specializations')} placeholder="Comma-separated, e.g. ergonomic chairs, standing desks" />
      </div>
      <div className="pf-field">
        <label className="pf-field-label" htmlFor="sp-service-specs">Service Specialisations</label>
        <input className="pf-input" id="sp-service-specs" value={form.service_specializations} onChange={field('service_specializations')} placeholder="Comma-separated, e.g. installation, bulk delivery" />
      </div>
      <div className="pf-field">
        <label className="pf-field-label" htmlFor="sp-customisation">Customisation Options</label>
        <input className="pf-input" id="sp-customisation" value={form.customisation_options} onChange={field('customisation_options')} placeholder="e.g. branding, engraving, colour choice" />
      </div>
      <div className="pf-field">
        <label className="pf-field-label" htmlFor="sp-brands">Brands Supplied</label>
        <input className="pf-input" id="sp-brands" value={form.brands_supplied} onChange={field('brands_supplied')} placeholder="Comma-separated brands or product types" />
      </div>

      {/* ── Geographic coverage ── */}
      <h3 className="pf-section-title" style={{ marginTop: 20 }}>Geographic Coverage</h3>
      <div className="pf-field-pair">
        <div className="pf-field">
          <label className="pf-field-label" htmlFor="sp-op-state">Operating State</label>
          <input className="pf-input" id="sp-op-state" value={form.operating_state} onChange={field('operating_state')} placeholder="State" />
        </div>
        <div className="pf-field">
          <label className="pf-field-label" htmlFor="sp-op-city">Operating City</label>
          <input className="pf-input" id="sp-op-city" value={form.operating_city} onChange={field('operating_city')} placeholder="City" />
        </div>
      </div>
      <div className="pf-field">
        <label className="pf-field-label" htmlFor="sp-service-area">Service Area</label>
        <input className="pf-input" id="sp-service-area" value={form.service_area} onChange={field('service_area')} placeholder="Address or general service area" />
      </div>
      <div className="pf-field">
        <label className="pf-field-label" htmlFor="sp-states-served">States Served</label>
        <input className="pf-input" id="sp-states-served" value={form.states_served} onChange={field('states_served')} placeholder="Comma-separated states" />
      </div>
      <div className="pf-field">
        <label className="pf-field-label" htmlFor="sp-cities-served">Cities Served</label>
        <input className="pf-input" id="sp-cities-served" value={form.cities_served} onChange={field('cities_served')} placeholder="Comma-separated cities" />
      </div>
      <label className="pf-check">
        <input type="checkbox" checked={form.supports_nationwide} onChange={field('supports_nationwide')} />
        <span>We support nationwide delivery</span>
      </label>

      {/* ── Fulfilment capacity ── */}
      <h3 className="pf-section-title" style={{ marginTop: 20 }}>Fulfilment Capacity</h3>
      <div className="pf-field">
        <label className="pf-field-label" htmlFor="sp-max-concurrent">Max Concurrent Orders (all categories)</label>
        <input className="pf-input" id="sp-max-concurrent" type="number" min="1" value={form.max_concurrent_orders ?? ''} onChange={field('max_concurrent_orders')} placeholder="Leave empty for unlimited" />
      </div>
      <div className="pf-field">
        <label className="pf-field-label" htmlFor="sp-delivery-regions">Delivery Regions</label>
        <input className="pf-input" id="sp-delivery-regions" value={form.delivery_coverage} onChange={field('delivery_coverage')} placeholder="Comma-separated areas, e.g. Lagos, Ibadan" />
      </div>

      <div className="pf-cap-list">
        {capacities.map(c => (
          <div key={c.category_id} className="pf-cap-row">
            <div className="pf-cap-row-head">
              <span className="pf-cap-row-title">{categoryName(c.category_id)}</span>
              <button className="pf-cap-remove" type="button" onClick={() => removeCapacityRow(c.category_id)}>
                <Trash2 size={13} /> Remove
              </button>
            </div>
            <div className="pf-cap-grid">
              <span className="pf-cap-cell">Max supply: <b>{c.max_supply_qty ?? '—'}</b></span>
              <span className="pf-cap-cell">Min order: <b>{c.min_order_qty ?? '—'}</b></span>
              <span className="pf-cap-cell">Available qty: <b>{c.available_qty ?? '—'}</b></span>
              <span className="pf-cap-cell">Fulfilment: <b>{c.estimated_fulfilment_days ? `${c.estimated_fulfilment_days} d` : '—'}</b></span>
              <span className="pf-cap-cell">Partial: <b>{c.supports_partial_fulfilment ? 'Yes' : 'No'}</b></span>
            </div>
          </div>
        ))}
      </div>
      <div className="pf-cap-add">
        <span className="pf-field-label">Add capacity for a category</span>
        <div className="pf-cap-add-grid">
          <select className="pf-input" value={newCapacity.category_id}
            onChange={(e) => setNewCapacity(p => ({ ...p, category_id: e.target.value }))}>
            <option value="">Select category…</option>
            {availCategories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input className="pf-input" type="number" min="0" placeholder="Max supply qty" value={newCapacity.max_supply_qty}
            onChange={(e) => setNewCapacity(p => ({ ...p, max_supply_qty: e.target.value }))} />
          <input className="pf-input" type="number" min="0" placeholder="Min order qty" value={newCapacity.min_order_qty}
            onChange={(e) => setNewCapacity(p => ({ ...p, min_order_qty: e.target.value }))} />
          <input className="pf-input" type="number" min="0" placeholder="Available qty" value={newCapacity.available_qty}
            onChange={(e) => setNewCapacity(p => ({ ...p, available_qty: e.target.value }))} />
          <input className="pf-input" type="number" min="0" placeholder="Fulfilment days" value={newCapacity.estimated_fulfilment_days}
            onChange={(e) => setNewCapacity(p => ({ ...p, estimated_fulfilment_days: e.target.value }))} />
        </div>
        <div className="pf-cap-add-foot">
          <label className="pf-check pf-check--inline">
            <input type="checkbox" checked={newCapacity.supports_partial_fulfilment}
              onChange={(e) => setNewCapacity(p => ({ ...p, supports_partial_fulfilment: e.target.checked }))} />
            <span>Supports partial fulfilment</span>
          </label>
          <button className="pf-cap-add-btn" type="button" onClick={addObjectCapacity} disabled={!newCapacity.category_id}>
            <Plus size={13} /> Add
          </button>
        </div>
      </div>

      {error && <p className="pf-supplier-error">{error}</p>}
      <button className="pf-save-btn" onClick={handleSave} disabled={saving}>
        <Save size={15} /> {saving ? 'Saving…' : 'Save Supplier Profile'}
      </button>
    </>
  )
}
