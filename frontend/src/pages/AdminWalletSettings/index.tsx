import { useState, useEffect, useCallback } from 'react'
import { Wallet, Save, RefreshCw } from 'lucide-react'
import { adminService } from '../../services/adminService'
import './AdminWalletSettings.css'

interface Setting {
  key: string
  value: any
  value_type: string
  label: string
  updated_at: string
}

export default function AdminWalletSettings() {
  const [settings, setSettings] = useState<Setting[]>([])
  const [formValues, setFormValues] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const fetchSettings = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data: Setting[] = await adminService.walletSettings() as Setting[]
      setSettings(data)
      const initial: Record<string, string> = {}
      data.forEach(s => { initial[s.key] = String(s.value) })
      setFormValues(initial)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load wallet settings')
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
      await adminService.walletSettingsUpdate({ settings: formValues })
      await fetchSettings()
      setSuccess('Wallet settings saved successfully')
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save wallet settings')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="aws-container">
        <div className="aws-loading">Loading wallet settings…</div>
      </div>
    )
  }

  return (
    <div className="aws-container">
      <div className="aws-header">
        <div className="aws-header-content">
          <div className="aws-header-left">
            <div className="aws-header-icon"><Wallet size={22} strokeWidth={2} /></div>
            <div>
              <h1>Wallet Settings</h1>
              <p>Configure contact access and the fee applied to platform-funded admin credits</p>
            </div>
          </div>
          <button className="aws-refresh-btn" onClick={fetchSettings} title="Refresh">
            <RefreshCw size={16} strokeWidth={2} />
          </button>
        </div>
      </div>

      {error && <div className="aws-alert aws-alert-error">{error}</div>}
      {success && <div className="aws-alert aws-alert-success">{success}</div>}

      <div className="aws-form">
        {settings.length === 0 ? (
          <p className="aws-empty">
            No wallet settings are available. Refresh the page or contact an administrator.
          </p>
        ) : settings.map(s => (
          <div className="aws-field" key={s.key}>
            <label className="aws-label" htmlFor={s.key}>{s.label}</label>
            <input
              id={s.key}
              className="aws-input"
              type="number"
              step={s.key === 'wallet_contact_duration_days' ? '1' : '0.01'}
              min={s.key === 'wallet_contact_duration_days' ? '1' : '0'}
              max={s.key === 'wallet_admin_credit_fee_percent' ? '99.99' : undefined}
              value={formValues[s.key] ?? ''}
              onChange={e => handleChange(s.key, e.target.value)}
            />
            <span className="aws-field-key">{s.key}</span>
          </div>
        ))}
      </div>

      <div className="aws-actions">
        <button className="aws-save-btn" onClick={handleSave} disabled={saving || settings.length === 0}>
          <Save size={16} strokeWidth={2} />
          {saving ? 'Saving…' : 'Save Settings'}
        </button>
      </div>
    </div>
  )
}
