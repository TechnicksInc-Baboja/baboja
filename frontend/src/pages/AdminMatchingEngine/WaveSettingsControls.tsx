// WaveSettingsControls — Phase 10 (C): progressive wave configuration.
//
// Defaults follow the spec: initial threshold 90%, minimum threshold
// 50%, reduction 5 percentage points per expansion, 24-hour seller
// response window. Coherence between these fields is validated
// server-side (min ≤ initial, reduction must fit the gap).
import { Waves } from 'lucide-react'

interface Props {
  config: Record<string, any>
  onChange: (key: string, value: any) => void
}

const REQUEST_WINDOW_OPTIONS = [2, 4, 6, 12, 24, 48, 72]

export default function WaveSettingsControls({ config, onChange }: Props) {
  const pct = (v: string | number) => Math.round(Number(v) * 100)
  const toBackend = (pctVal: number) => String(pctVal / 100)

  const initial = pct(config.threshold_default)
  const minimum = pct(config.threshold_min)
  const reduction = Math.round(Number(config.threshold_reduction) * 100)

  const coherent = minimum <= initial && reduction <= initial - minimum && reduction > 0

  return (
    <div className="ame-card">
      <div className="ame-card-header">
        <h3><Waves size={16} /> Progressive Waves</h3>
        {!coherent && (
          <span className="ame-badge ame-badge-danger">Incoherent</span>
        )}
      </div>
      <div className="ame-card-body">
        {!coherent && (
          <div className="ame-alert ame-alert-error ame-alert-tight">
            Minimum threshold cannot exceed the initial threshold, and the
            reduction must fit between them (validated server-side).
          </div>
        )}

        <div className="ame-field">
          <label className="ame-label">
            Initial Matching Threshold
            <span className="ame-label-value">{initial}% (default 90%)</span>
          </label>
          <div className="ame-slider-row">
            <input
              type="range" min={50} max={100} step={5}
              value={initial}
              onChange={e => onChange('threshold_default', toBackend(Number(e.target.value)))}
              className="ame-input"
            />
            <span className="ame-slider-value">{initial}%</span>
          </div>
        </div>

        <div className="ame-field">
          <label className="ame-label">
            Minimum Threshold
            <span className="ame-label-value">{minimum}% (default 50%)</span>
          </label>
          <div className="ame-slider-row">
            <input
              type="range" min={10} max={90} step={5}
              value={minimum}
              onChange={e => onChange('threshold_min', toBackend(Number(e.target.value)))}
              className="ame-input"
            />
            <span className="ame-slider-value">{minimum}%</span>
          </div>
        </div>

        <div className="ame-field">
          <label className="ame-label">
            Threshold Reduction
            <span className="ame-label-value">{reduction}pp (default 5pp)</span>
          </label>
          <div className="ame-slider-row">
            <input
              type="range" min={1} max={20} step={1}
              value={reduction}
              onChange={e => onChange('threshold_reduction', String(Number(e.target.value) / 100))}
              className="ame-input"
            />
            <span className="ame-slider-value">{reduction}pp</span>
          </div>
        </div>

        <div className="ame-field">
          <label className="ame-label">
            Notification Response Window
            <span className="ame-label-value">hours (default 24)</span>
          </label>
          <select
            className="ame-select"
            value={config.wave_interval_hours}
            onChange={e => onChange('wave_interval_hours', parseInt(e.target.value) || 24)}
          >
            {REQUEST_WINDOW_OPTIONS.map(h => (
              <option key={h} value={h}>{h} hours</option>
            ))}
          </select>
        </div>

        <div className="ame-field">
          <label className="ame-label">Maximum Sellers Per Wave</label>
          <input
            type="number" min={1} max={100}
            value={config.sellers_per_wave}
            onChange={e => onChange('sellers_per_wave', parseInt(e.target.value) || 10)}
            className="ame-input"
          />
        </div>

        <div className="ame-field">
          <label className="ame-label">Reminder Policy</label>
          <select
            className="ame-select"
            value={config.reminder_policy}
            onChange={e => onChange('reminder_policy', e.target.value)}
          >
            <option value="none">No reminders</option>
            <option value="single">One reminder after the response window</option>
            <option value="repeated">Reminder on every expansion</option>
          </select>
        </div>

        <div className="ame-field">
          <label className="ame-label">Behaviour At Minimum Threshold</label>
          <select
            className="ame-select"
            value={config.min_threshold_policy}
            onChange={e => onChange('min_threshold_policy', e.target.value)}
          >
            <option value="keep_matching">Keep matching at the minimum threshold</option>
            <option value="cancel_matching">Stop matching at the minimum threshold</option>
          </select>
        </div>
      </div>
    </div>
  )
}
