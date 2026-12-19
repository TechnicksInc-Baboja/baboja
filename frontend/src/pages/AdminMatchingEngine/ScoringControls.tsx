// ScoringControls — Phase 10 (B): scoring weight configuration.
//
// The eight ranking weights from the phase spec map onto the backend
// factor weights (plus the semantic similarity weight). The enabled
// weights must total 100%; the server enforces this and the UI shows a
// live total with a one-click normalise that scales enabled weights
// (preserving their ratios) to exactly 100%.
import { Sliders } from 'lucide-react'

interface WeightDef {
  field: string
  label: string
  group: 'primary' | 'advanced'
}

// backend factor fields not surfaced as a top-level spec row; they are
// reachable under "advanced" so totals can be tuned to 100%.
const ADVANCED: WeightDef[] = [
  { field: 'weight_feedback', label: 'Buyer feedback', group: 'advanced' },
  { field: 'weight_delivery', label: 'Delivery reliability', group: 'advanced' },
  { field: 'weight_subscription', label: 'Subscription tier', group: 'advanced' },
]

const PRIMARY: WeightDef[] = [
  { field: 'weight_category_fit', label: 'Specialisation', group: 'primary' },
  { field: 'weight_workload', label: 'Fulfilment capacity', group: 'primary' },
  { field: 'weight_trust', label: 'Trust', group: 'primary' },
  { field: 'weight_location', label: 'Geographic fit', group: 'primary' },
  { field: 'weight_budget', label: 'Historical pricing', group: 'primary' },
  { field: 'weight_response', label: 'Response performance', group: 'primary' },
  { field: 'weight_completion', label: 'Completion performance', group: 'primary' },
  { field: 'weight_availability', label: 'Availability', group: 'primary' },
]

const ALL_FIELDS = [...PRIMARY, ...ADVANCED].map(w => w.field)

interface Props {
  config: Record<string, any>
  onChange: (key: string, value: any) => void
  onChangeMany: (values: Record<string, any>) => void
}

function weightsTotal(config: Record<string, any>): number {  const similarity = Number(config.similarity_weight ?? 0)
  const weightSum = ALL_FIELDS
    .map(f => Number(config[f] ?? 0))
    .reduce((a, b) => a + b, 0)
  return similarity + weightSum
}

export default function ScoringControls({ config, onChange, onChangeMany }: Props) {
  const total = weightsTotal(config)
  const balanced = Math.abs(total - 1) <= 0.005

  const slider = (field: string, label: string) => {
    const value = Number(config[field] ?? 0)
    return (
      <div className="ame-field" key={field}>
        <label className="ame-label">
          {label} Weight
          <span className="ame-label-value">
            {value > 0 ? `${Math.round(value * 100)}%` : 'off'}
          </span>
        </label>
        <div className="ame-slider-row">
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(value * 100)}
            onChange={e => onChange(field, String(Number(e.target.value) / 100))}
            className="ame-input"
          />
          <span className="ame-slider-value">{Math.round(value * 100)}%</span>
        </div>
      </div>
    )
  }

  const normalise = () => {
    // Scale the enabled (non-zero) weights preserving their ratios so
    // the total is exactly 100%. Rounding to whole percentage points is
    // corrected by adjusting the largest weight.
    const values = [config.similarity_weight, ...ALL_FIELDS.map(f => config[f])]
    const sum = values.reduce((a, b) => a + Number(b ?? 0), 0)
    if (sum <= 0) return
    const scaled: Record<string, any> = {}
    const pct = (v: any) => Math.round((Number(v) / sum) * 100)
    scaled.similarity_weight = String(pct(config.similarity_weight) / 100)
    ALL_FIELDS.forEach(f => {
      scaled[f] = String(pct(config[f]) / 100)
    })
    // Fix rounding drift on the largest enabled weight.
    const drift =
      Math.round(weightsTotal(scaled) * 100) - 100
    if (drift !== 0) {
      const biggest = Object.entries(scaled)
        .sort((a, b) => Number(b[1]) - Number(a[1]))[0]
      if (biggest) {
        scaled[biggest[0]] = String(Math.max(0, Number(biggest[1]) * 100 - drift) / 100)
      }
    }
    onChangeMany(scaled)
  }

  return (
    <div className="ame-card">
      <div className="ame-card-header">
        <h3><Sliders size={16} /> Scoring Weights</h3>
        <span
          className={`ame-badge ${balanced ? 'ame-badge-success' : 'ame-badge-danger'}`}
          title="Enabled weights must total 100% — validated server-side"
        >
          {Math.round(total * 100)}% of 100%
        </span>
      </div>
      <div className="ame-card-body">
        {!balanced && (
          <div className="ame-alert ame-alert-error ame-alert-tight">
            Enabled weights total {Math.round(total * 100)}%. The server rejects
            totals ≠ 100%. Scale the weights or switch unused ones off.
          </div>
        )}
        {total !== 0 && (
          <button className="ame-btn ame-btn-outline ame-btn-sm" onClick={normalise}>
            {balanced ? 'Auto-balance to 100%' : 'Scale weights to 100%'}
          </button>
        )}

        {slider('similarity_weight', 'Semantic similarity')}

        {PRIMARY.map(w => slider(w.field, w.label))}
      </div>
      <div style={{ borderTop: '1px solid #334155', }} />
      <div className="ame-card-body" style={{ paddingTop: 12 }}>
        <label className="ame-label" style={{ marginBottom: 8 }}>Advanced factors</label>
        {ADVANCED.map(w => slider(w.field, w.label))}
      </div>
    </div>
  )
}
