import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw, Save } from 'lucide-react'
import { adminService } from '../../services/adminService'
import './AdminFees.css'

interface Setting {
  key: string
  value: string | number
  value_type: string
  label: string
  updated_at: string
}

interface FeeSettingsResponse {
  settings: Setting[]
  can_manage_commission: boolean
}

const GROUPS = [
  {
    title: 'Buyer and seller contact access',
    description: 'Set separate access fees and access windows for each side of the marketplace.',
    keys: ['wallet_contact_fee', 'wallet_contact_duration_days', 'buyer_contact_fee', 'buyer_contact_duration_days'],
  },
  {
    title: 'Order commission',
    description: 'The flat fee applies to seller shares up to and including ₦5,000. Above that, the percentage applies to the entire gross seller share.',
    keys: ['platform_commission_fee', 'platform_commission_percent'],
  },
  {
    title: 'Reel fees and durations',
    description: 'Control comment access and Reel visibility. Seller posting is disabled by the current role policy, so its fee is not charged.',
    keys: ['reel_seller_post_fee', 'reel_comment_access_fee', 'reel_comment_access_hours', 'reel_expiry_hours'],
  },
  {
    title: 'Wallet administration',
    description: 'Fee percentage applied to platform-funded wallet credits.',
    keys: ['wallet_admin_credit_fee_percent'],
  },
]

const COMMISSION_KEYS = new Set(['platform_commission_fee', 'platform_commission_percent'])
const AMOUNT_KEYS = new Set([
  'platform_commission_fee',
  'wallet_contact_fee',
  'buyer_contact_fee',
  'reel_seller_post_fee',
  'reel_comment_access_fee',
])
const PERCENT_KEYS = new Set(['platform_commission_percent', 'wallet_admin_credit_fee_percent'])
const DURATION_KEYS = new Set([
  'wallet_contact_duration_days',
  'buyer_contact_duration_days',
  'reel_comment_access_hours',
  'reel_expiry_hours',
])

function fieldHint(key: string) {
  if (key === 'platform_commission_fee') return '₦ amount · applies through ₦5,000 inclusive'
  if (key === 'platform_commission_percent') return '% of the entire seller share above ₦5,000'
  if (key.endsWith('_duration_days')) return 'Whole number of days'
  if (key.endsWith('_hours')) return 'Whole number of hours'
  if (PERCENT_KEYS.has(key)) return 'Percentage from 0% up to 99.99%'
  return '₦ amount'
}

function inputStep(key: string) {
  return DURATION_KEYS.has(key) ? '1' : '0.01'
}

export default function AdminFees() {
  const [settings, setSettings] = useState<Setting[]>([])
  const [formValues, setFormValues] = useState<Record<string, string>>({})
  const [initialValues, setInitialValues] = useState<Record<string, string>>({})
  const [canManageCommission, setCanManageCommission] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const fetchSettings = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const response = await adminService.fees() as FeeSettingsResponse
      const values: Record<string, string> = {}
      response.settings.forEach((setting) => {
        values[setting.key] = String(setting.value)
      })
      setSettings(response.settings)
      setFormValues(values)
      setInitialValues(values)
      setCanManageCommission(response.can_manage_commission)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load fee settings')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchSettings() }, [fetchSettings])

  const settingsByKey = useMemo(
    () => new Map(settings.map((setting) => [setting.key, setting])),
    [settings],
  )

  const changedValues = useMemo(() => {
    return Object.fromEntries(
      Object.entries(formValues).filter(([key, value]) => (
        value !== initialValues[key] && (canManageCommission || !COMMISSION_KEYS.has(key))
      )),
    )
  }, [canManageCommission, formValues, initialValues])

  const handleSave = async () => {
    if (Object.keys(changedValues).length === 0) return
    setSaving(true)
    setError(null)
    setSuccess(null)
    try {
      await adminService.feesUpdate({ settings: changedValues })
      await fetchSettings()
      setSuccess('Fee settings saved successfully.')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save fee settings')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <div className="afees-container"><div className="afees-loading">Loading fee settings…</div></div>
  }

  return (
    <div className="afees-container">
      <header className="afees-header">
        <div>
          <h1>Fee Controls</h1>
          <p>Manage platform fees and access durations used across web, mobile, and backend transactions.</p>
        </div>
        <button className="afees-refresh" type="button" onClick={fetchSettings} title="Refresh fee settings">
          <RefreshCw size={16} />
        </button>
      </header>

      {error && <div className="afees-alert afees-error" role="alert">{error}</div>}
      {success && <div className="afees-alert afees-success" role="status">{success}</div>}

      <div className="afees-groups">
        {GROUPS.map((group) => (
          <section className="afees-card" key={group.title}>
            <div className="afees-card-heading">
              <h2>{group.title}</h2>
              <p>{group.description}</p>
            </div>
            <div className="afees-fields">
              {group.keys.map((key) => {
                const setting = settingsByKey.get(key)
                if (!setting) return null
                const commissionLocked = COMMISSION_KEYS.has(key) && !canManageCommission
                return (
                  <div className="afees-field" key={key}>
                    <label htmlFor={`fee-${key}`}>{setting.label}</label>
                    <input
                      id={`fee-${key}`}
                      type="number"
                      min="0"
                      max={PERCENT_KEYS.has(key) ? '99.99' : undefined}
                      step={inputStep(key)}
                      value={formValues[key] ?? ''}
                      disabled={commissionLocked}
                      onChange={(event) => setFormValues((current) => ({
                        ...current,
                        [key]: event.target.value,
                      }))}
                    />
                    <span>{fieldHint(key)}</span>
                  </div>
                )
              })}
            </div>
            {GROUPS[1] === group && !canManageCommission && (
              <p className="afees-permission-note">Only super administrators can change commission settings.</p>
            )}
          </section>
        ))}
      </div>

      <div className="afees-actions">
        <button type="button" onClick={handleSave} disabled={saving || Object.keys(changedValues).length === 0}>
          <Save size={16} />
          {saving ? 'Saving…' : 'Save fee settings'}
        </button>
      </div>
    </div>
  )
}
