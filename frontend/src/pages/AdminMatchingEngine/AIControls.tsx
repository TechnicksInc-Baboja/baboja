// AIControls — Phase 10 (E): AI/embedding configuration.
//
// Provider secrets are never requested or rendered; the backend AI
// config endpoint exposes only model metadata and availability.
import { useState, useEffect, useCallback } from 'react'
import { Cpu, RefreshCw } from 'lucide-react'
import { adminMatchingService } from '../../services/adminMatchingService'
import { useReasonPrompt } from './useReasonPrompt'

interface Props {
  config: Record<string, any>
  onChange: (key: string, value: any) => void
}

interface AIInfo {
  backend: string
  model_version?: string
  supported_models: { value: string; label: string }[]
  provider_configured: boolean
  provider?: string | null
}

interface EmbeddingError {
  id: number
  backend: string
  context: string
  ref_id: number | null
  message: string
  created_at: string
}

export default function AIControls({ config, onChange }: Props) {
  const [info, setInfo] = useState<AIInfo | null>(null)
  const [errors, setErrors] = useState<EmbeddingError[]>([])
  const [expanded, setExpanded] = useState(false)
  const { ask, view } = useReasonPrompt()

  const refresh = useCallback(async () => {
    const [cfg, errs] = await Promise.allSettled([
      adminMatchingService.getAIConfig(),
      adminMatchingService.getAIErrors(),
    ])
    if (cfg.status === 'fulfilled') setInfo(cfg.value as AIInfo)
    if (errs.status === 'fulfilled') {
      const list = (errs.value as any)?.results ?? errs.value
      setErrors(Array.isArray(list) ? list : [])
    }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  const regenerate = () => {
    ask(
      {
        title: 'Regenerate Embeddings',
        description:
          'Re-runs matching with the configured embedding model for every ' +
          'demand in the MATCHING state. A reason is required.',
        requireReason: true,
        confirmLabel: 'Regenerate',
      },
      async (reason: string) => {
        await adminMatchingService.regenerateEmbeddings(reason)
        refresh()
      },
    )
  }

  return (
    <div className="ame-card">
      {view}
      <div className="ame-card-header">
        <h3><Cpu size={16} /> AI Configuration</h3>
        {info && (
          <span className={`ame-badge ${info.provider_configured ? 'ame-badge-success' : 'ame-badge-inactive'}`}>
            {info.provider_configured ? `${info.provider ?? 'provider'} active` : 'local models'}
          </span>
        )}
      </div>
      <div className="ame-card-body">
        <div className="ame-toggle-row">
          <span className="ame-toggle-label">Enable AI Matching</span>
          <label className="ame-toggle">
            <input
              type="checkbox"
              checked={config.enable_ai_matching}
              onChange={e => onChange('enable_ai_matching', e.target.checked)}
            />
            <span className="ame-toggle-slider" />
          </label>
        </div>

        <div className="ame-field">
          <label className="ame-label">Embedding Model</label>
          <select
            className="ame-select"
            value={config.embedding_model}
            onChange={e => onChange('embedding_model', e.target.value)}
          >
            {(info?.supported_models ?? [
              { value: 'all-MiniLM-L6-v2', label: 'all-MiniLM-L6-v2 (384d, local)' },
              { value: 'intfloat/e5-small-v2', label: 'intfloat/e5-small-v2 (384d, local)' },
              { value: 'BAAI/bge-small-en-v1.5', label: 'BAAI/bge-small-en-v1.5 (384d, local)' },
            ]).map(m => (
              <option key={m.value} value={m.value}>{m.label}</option>
            ))}
          </select>
          {info && (
            <div className="ame-label-value" style={{ marginTop: 6 }}>
              Backend: {info.backend || 'local'}
              {info.model_version ? ` · model version ${info.model_version}` : ''}
            </div>
          )}
        </div>

        <div className="ame-field">
          <div className="ame-label" style={{ justifyContent: 'space-between' }}>
            <span className="ame-label">Embedding generation errors{errors.length ? ` (${errors.length})` : ''}</span>
            <span style={{ display: 'flex', gap: 6 }}>
              <button className="ame-btn ame-btn-outline ame-btn-sm" onClick={refresh} title="Refresh">
                <RefreshCw size={12} />
              </button>
              <button className="ame-btn ame-btn-warning ame-btn-sm" onClick={regenerate}>
                Regenerate…
              </button>
            </span>
          </div>
          {errors.length === 0 ? (
            <div className="ame-empty" style={{ padding: '12px 0' }}>No embedding errors recorded.</div>
          ) : (
            <div className="ame-table-wrap">
              <table className="ame-table">
                <thead>
                  <tr><th>Time</th><th>Context</th><th>Message</th></tr>
                </thead>
                <tbody>
                  {(expanded ? errors : errors.slice(0, 3)).map(e => (
                    <tr key={e.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {new Date(e.created_at).toLocaleString()}
                      </td>
                      <td>
                        <span className="ame-badge ame-badge-inactive">
                          {e.context}{e.ref_id != null ? `#${e.ref_id}` : ''}
                        </span>
                      </td>
                      <td style={{ color: '#fca5a5', fontSize: 12 }}>{e.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {errors.length > 3 && (
                <button
                  className="ame-btn ame-btn-outline ame-btn-sm"
                  style={{ marginTop: 8 }}
                  onClick={() => setExpanded(!expanded)}
                >
                  {expanded ? 'Show fewer' : `Show all ${errors.length}`}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
