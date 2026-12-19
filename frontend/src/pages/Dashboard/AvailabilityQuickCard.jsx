import { useEffect, useState } from 'react'
import { Activity } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { authService } from '../../services'

const AVAIL_STATES = [
  { value: 'available',        label: 'Available',        color: '#16A34A' },
  { value: 'limited_capacity', label: 'Limited Capacity', color: '#F59E0B' },
  { value: 'busy',             label: 'Busy',             color: '#DC2626' },
  { value: 'unavailable',      label: 'Unavailable',      color: '#6C757D' },
]

export default function AvailabilityQuickCard() {
  const { user, setUser } = useApp()
  const availability = user?.seller_profile?.availability ?? 'available'
  const [current, setCurrent] = useState(availability)
  const [saving, setSaving] = useState(false)

  // On a hard reload `user` is still null on the first render, so the state
  // above locks to "available". Re-sync whenever the profile arrives/changes.
  useEffect(() => { setCurrent(availability) }, [availability])

  if (!user?.is_seller) return null

  const setAvailability = async (value) => {
    if (value === current || saving) return
    setSaving(true)
    try {
      await authService.updateSellerProfile({ availability: value })
      setCurrent(value)
      if (user?.seller_profile) {
        const updated = {
          ...user,
          seller_profile: { ...user.seller_profile, availability: value },
        }
        setUser(updated)
        localStorage.setItem('rd_user', JSON.stringify(updated))
      }
    } catch {
      /* keep previous state on failure */
    } finally {
      setSaving(false)
    }
  }

  const active = AVAIL_STATES.find(s => s.value === current) ?? AVAIL_STATES[0]

  // Phase 11: remaining supply capacity, read straight from the auth
  // context (user.seller_profile) — no additional API calls.
  const profile = user?.seller_profile
  const capacities = Array.isArray(profile?.capacities) ? profile.capacities : []

  return (
    <div className="db-section">
      <h3 className="db-section-title">My Availability</h3>
      <div className="db-chart-card avq-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <Activity size={15} color={active.color} strokeWidth={2} />
          <span style={{ fontSize: 13.5, fontWeight: 700, color: active.color }}>
            {active.label} — controls your visibility to new matching opportunities
          </span>
        </div>
        <div className="avq-buttons">
          {AVAIL_STATES.map(state => (
            <button
              key={state.value}
              type="button"
              disabled={saving}
              className={`avq-btn${current === state.value ? ' avq-btn--on' : ''}`}
              style={current === state.value ? { borderColor: state.color, color: state.color, background: `${state.color}12` } : {}}
              onClick={() => setAvailability(state.value)}
            >
              {state.label}
            </button>
          ))}
        </div>
        {(profile?.max_concurrent_orders != null || capacities.length > 0) && (
          <div className="avq-capacity">
            <span className="avq-capacity-label">Supply capacity</span>
            <div className="avq-capacity-chips">
              {profile?.max_concurrent_orders != null && (
                <span className="avq-capacity-chip">
                  Max concurrent orders: {profile.max_concurrent_orders}
                </span>
              )}
              {capacities.map((c) => (
                <span
                  key={c.category_id}
                  className="avq-capacity-chip"
                  title={c.max_supply_qty != null
                    ? `${c.available_qty} of ${c.max_supply_qty} available`
                    : undefined}
                >
                  {c.category_name ?? `Category #${c.category_id}`}
                  {c.available_qty != null && <>: {c.available_qty} available</>}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
