// EligibilityControls — Phase 10 (D): supplier eligibility configuration.
//
// These are matching-eligibility gates. Hard restrictions (bans,
// suspensions, admin exclusions, mutual blocks) are evaluated first in
// the eligibility engine and can never be overridden by anything shown
// here.
import { ShieldCheck, ShieldAlert } from 'lucide-react'

interface Props {
  config: Record<string, any>
  onChange: (key: string, value: any) => void
}

export default function EligibilityControls({ config, onChange }: Props) {
  return (
    <div className="ame-card">
      <div className="ame-card-header">
        <h3><ShieldCheck size={16} /> Supplier Eligibility</h3>
        <span className="ame-badge ame-badge-inactive" title="Bans, suspensions and admin exclusions always apply first and cannot be overridden here">
          <ShieldAlert size={11} style={{ verticalAlign: -2, marginRight: 4 }} />
          Hard gates first
        </span>
      </div>
      <div className="ame-card-body">
        <div className="ame-field">
          <label className="ame-label">
            Minimum Trust Score
            <span className="ame-label-value">
              {Number(config.min_trust_score) > 0 ? Number(config.min_trust_score) : 'off'} (0 = off)
            </span>
          </label>
          <input
            type="number"
            min={0}
            max={100}
            step={1}
            value={config.min_trust_score}
            onChange={e => onChange('min_trust_score', e.target.value)}
            className="ame-input"
          />
        </div>

        <div className="ame-toggle-row">
          <span className="ame-toggle-label">Identity verification required</span>
          <label className="ame-toggle">
            <input
              type="checkbox"
              checked={config.require_identity_verified}
              onChange={e => onChange('require_identity_verified', e.target.checked)}
            />
            <span className="ame-toggle-slider" />
          </label>
        </div>

        <div className="ame-toggle-row">
          <span className="ame-toggle-label">Active subscription required for matching</span>
          <label className="ame-toggle">
            <input
              type="checkbox"
              checked={config.require_active_subscription}
              onChange={e => onChange('require_active_subscription', e.target.checked)}
            />
            <span className="ame-toggle-slider" />
          </label>
        </div>

        <div className="ame-field">
          <label className="ame-label">
            Geographic restrictions
            <span className="ame-label-value">comma-separated, empty = none</span>
          </label>
          <input
            type="text"
            placeholder="e.g. Lagos, Abuja (a seller must cover one of these)"
            value={config.restricted_regions ?? ''}
            onChange={e => onChange('restricted_regions', e.target.value)}
            className="ame-input"
          />
        </div>

        <div className="ame-field">
          <label className="ame-label">
            Budget Tolerance
            <span className="ame-label-value">{Number(config.budget_tolerance_percent)}% over budget</span>
          </label>
          <input
            type="number"
            min={0}
            max={100}
            step={1}
            value={config.budget_tolerance_percent}
            onChange={e => onChange('budget_tolerance_percent', e.target.value)}
            className="ame-input"
          />
        </div>

        <div className="ame-toggle-row">
          <span className="ame-toggle-label">Fulfilment capacity declared required</span>
          <label className="ame-toggle">
            <input
              type="checkbox"
              checked={config.require_capacity_data}
              onChange={e => onChange('require_capacity_data', e.target.checked)}
            />
            <span className="ame-toggle-slider" />
          </label>
        </div>

        <div className="ame-toggle-row">
          <span className="ame-toggle-label">Partial fulfilment permitted by default</span>
          <label className="ame-toggle">
            <input
              type="checkbox"
              checked={config.partial_fulfilment_default}
              onChange={e => onChange('partial_fulfilment_default', e.target.checked)}
            />
            <span className="ame-toggle-slider" />
          </label>
        </div>
      </div>
    </div>
  )
}
