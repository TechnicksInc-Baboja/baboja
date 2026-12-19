import { useState, useEffect, useCallback } from 'react'
import { Save, RefreshCw } from 'lucide-react'
import { adminService } from '../../services/adminService'
import './AdminSettings.css'

interface Setting {
  key: string
  value: any
  value_type: string
  label: string
  updated_at: string
}

const FEE_SETTING_KEYS = new Set([
  'platform_commission_fee',
  'platform_commission_percent',
  'wallet_contact_fee',
  'wallet_contact_duration_days',
  'buyer_contact_fee',
  'buyer_contact_duration_days',
  'wallet_admin_credit_fee_percent',
  'reel_seller_post_fee',
  'reel_comment_access_fee',
  'reel_comment_access_hours',
  'reel_expiry_hours',
])

export default function AdminSettings() {
  const [settings, setSettings] = useState<Setting[]>([])
  const [formValues, setFormValues] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const generalSettings = settings.filter(setting => !FEE_SETTING_KEYS.has(setting.key))

  const fetchSettings = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data: Setting[] = await adminService.settings() as Setting[]
      setSettings(data)
      const initial: Record<string, string> = {}
      data.forEach(s => { initial[s.key] = String(s.value) })
      setFormValues(initial)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load settings')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchSettings() }, [fetchSettings])

  const handleChange = (key: string, value: string) => {
    setFormValues(prev => ({ ...prev, [key]: value }))
  }

  const handleSave = async () => {
    setSaving(true)
    setError(null)
    setSuccess(null)
    try {
      const updates = Object.fromEntries(
        generalSettings.map(setting => [
          setting.key,
          setting.value_type === 'boolean'
            ? formValues[setting.key] === 'true'
            : formValues[setting.key],
        ]),
      )
      await adminService.settingsUpdate({ settings: updates })
      setSuccess('Settings saved successfully')
      await fetchSettings()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save settings')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="aps-container">
        <div className="aps-loading">Loading settings…</div>
      </div>
    )
  }

  return (
    <div className="aps-container">
      <div className="aps-header">
        <div className="aps-header-content">
          <div className="aps-header-left">
            <h1>Platform Settings</h1>
            <p>Configure global platform parameters</p>
          </div>
          <button className="aps-refresh-btn" onClick={fetchSettings} title="Refresh">
            <RefreshCw size={16} strokeWidth={2} />
          </button>
        </div>
      </div>

      {error && <div className="aps-alert aps-alert-error">{error}</div>}
      {success && <div className="aps-alert aps-alert-success">{success}</div>}

      <div className="aps-form">
        {generalSettings.map(s => (
          <div className="aps-field" key={s.key}>
            <label className="aps-label" htmlFor={s.key}>{s.label}</label>
            {s.value_type === 'boolean' ? (
              <input
                id={s.key}
                className="aps-input aps-input--checkbox"
                type="checkbox"
                checked={formValues[s.key] === 'true'}
                onChange={e => handleChange(s.key, String(e.target.checked))}
              />
            ) : s.value_type === 'decimal' || s.value_type === 'string' ? (
              <input
                id={s.key}
                className="aps-input"
                type={s.value_type === 'decimal' ? 'number' : 'text'}
                step={s.value_type === 'decimal' ? '0.01' : undefined}
                value={formValues[s.key] ?? ''}
                onChange={e => handleChange(s.key, e.target.value)}
              />
            ) : (
              <input
                id={s.key}
                className="aps-input"
                type="text"
                value={formValues[s.key] ?? ''}
                onChange={e => handleChange(s.key, e.target.value)}
              />
            )}
            <span className="aps-field-key">{s.key}</span>
          </div>
        ))}
      </div>

      <div className="aps-actions">
        <button className="aps-save-btn" onClick={handleSave} disabled={saving}>
          <Save size={16} strokeWidth={2} />
          {saving ? 'Saving…' : 'Save Settings'}
        </button>
      </div>
    </div>
  )
}
