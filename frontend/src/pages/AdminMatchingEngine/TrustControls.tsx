import { useState } from 'react'
import { Shield } from 'lucide-react'

interface Props {
  config: Record<string, any>
  onChange: (key: string, value: any) => void
  adminMatchingService: any
}

export default function TrustControls({ config, onChange, adminMatchingService }: Props) {
  const [searchId, setSearchId] = useState('')
  const [sellerTrust, setSellerTrust] = useState<{ seller_id: number; trust_score: string } | null>(null)
  const [overrideValue, setOverrideValue] = useState('')
  const [trustLoading, setTrustLoading] = useState(false)
  const [trustError, setTrustError] = useState<string | null>(null)

  const handleSearch = async () => {
    if (!searchId) return
    setTrustLoading(true)
    setTrustError(null)
    try {
      const data = await adminMatchingService.getSellerTrust(searchId)
      setSellerTrust(data as any)
      setOverrideValue((data as any)?.trust_score ?? '')
    } catch {
      setTrustError('Seller not found')
      setSellerTrust(null)
    } finally {
      setTrustLoading(false)
    }
  }

  const handleOverride = async () => {
    if (!sellerTrust || !overrideValue) return
    try {
      await adminMatchingService.updateSellerTrust(sellerTrust.seller_id, {
        trust_score: overrideValue,
      })
      setTrustError(null)
      setSellerTrust({ ...sellerTrust, trust_score: overrideValue })
    } catch {
      setTrustError('Failed to update trust score')
    }
  }

  const slider = (key: string, label: string, min: number, max: number, step: number) => (
    <div className="ame-field">
      <label className="ame-label">
        {label}
        <span className="ame-label-value">{config[key]}</span>
      </label>
      <div className="ame-slider-row">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={config[key]}
          onChange={e => onChange(key, e.target.value)}
          className="ame-input"
        />
        <span className="ame-slider-value">{config[key]}</span>
      </div>
    </div>
  )

  return (
    <div className="ame-card">
      <div className="ame-card-header">
        <h3><Shield size={16} /> Trust System Controls</h3>
      </div>
      <div className="ame-card-body">
        {slider('review_impact_weight', 'Review Impact Weight', 0, 5, 0.1)}
        {slider('dispute_penalty_weight', 'Dispute Penalty Weight', 0, 10, 0.1)}
        {slider('fraud_penalty_weight', 'Fraud Penalty Weight', 0, 10, 0.1)}

        <div className="ame-field">
          <label className="ame-label">
            Trust Score Decay (days)
          </label>
          <input
            type="number"
            min={1}
            max={365}
            value={config.trust_score_decay_days}
            onChange={e => onChange('trust_score_decay_days', parseInt(e.target.value) || 90)}
            className="ame-input"
          />
        </div>

        <div style={{ borderTop: '1px solid #334155', marginTop: 16, paddingTop: 16 }}>
          <label className="ame-label" style={{ marginBottom: 8 }}>
            Seller Trust Override
          </label>
          <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            <input
              type="number"
              placeholder="Seller ID"
              value={searchId}
              onChange={e => setSearchId(e.target.value)}
              className="ame-input"
              style={{ flex: 1 }}
            />
            <button className="ame-btn ame-btn-outline ame-btn-sm" onClick={handleSearch} disabled={trustLoading}>
              Search
            </button>
          </div>
          {trustError && <div style={{ color: '#dc2626', fontSize: 12, marginBottom: 8 }}>{trustError}</div>}
          {sellerTrust && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <span style={{ fontSize: 13, color: '#94a3b8' }}>
                Current: <strong style={{ color: '#f1f5f9' }}>{sellerTrust.trust_score}</strong>
              </span>
              <input
                type="number"
                min={0}
                max={100}
                value={overrideValue}
                onChange={e => setOverrideValue(e.target.value)}
                className="ame-input"
                style={{ width: 80 }}
              />
              <button className="ame-btn ame-btn-primary ame-btn-sm" onClick={handleOverride}>
                Override
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
