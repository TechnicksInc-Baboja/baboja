// GlobalControls — Phase 10 (A): global matching engine controls.
//
// Enable / disable / pause / resume matching via the dedicated admin
// endpoints, plus the global evaluation switches. Every global state
// change prompts for a reason and is recorded in the admin audit log.
// The evaluation switches are part of the configuration payload and are
// saved together with the rest of the configuration.
import { useState } from 'react'
import { Power, PauseCircle, PlayCircle } from 'lucide-react'
import { useReasonPrompt } from './useReasonPrompt'

interface Props {
  config: Record<string, any>
  onChange: (key: string, value: any) => void
  adminMatchingService: any
  onRefresh: () => void
  onResult: (message: string | null, error: string | null) => void
}

export default function GlobalControls({ config, onChange, adminMatchingService, onRefresh, onResult }: Props) {
  const { ask, view } = useReasonPrompt()
  const [busy, setBusy] = useState(false)

  const guard = async (title: string, requireReason: boolean, action: (reason: string) => Promise<any>) => {
    ask(
      {
        title,
        description: 'Recorded in the admin audit log with your identity and a timestamp.',
        requireReason,
      },
      async (reason: string) => {
        setBusy(true)
        try {
          const res = await action(reason)
          onResult(
            (res as any)?.status ? String((res as any).status).replace(/_/g, ' ') : 'Action applied',
            null,
          )
          onRefresh()
        } catch (err) {
          onResult(null, err instanceof Error ? err.message : 'Action failed')
        } finally {
          setBusy(false)
        }
      },
    )
  }

  const running = config.matching_enabled && !config.matching_paused

  return (
    <div className="ame-card">
      {view}
      <div className="ame-card-header">
        <h3><Power size={16} /> Global Controls</h3>
        <span className={`ame-badge ${running ? 'ame-badge-success' : 'ame-badge-warning'}`}>
          {config.matching_enabled ? (config.matching_paused ? 'Paused' : 'Running') : 'Disabled'}
        </span>
      </div>
      <div className="ame-card-body">
        <div className="ame-actions ame-global-actions" style={{ gap: 8 }}>
          <button
            className="ame-btn ame-btn-primary ame-btn-sm"
            disabled={busy || config.matching_enabled}
            onClick={() => guard('Enable Matching', false, reason => adminMatchingService.enableMatching(reason))}
          >
            <Power size={14} /> Enable
          </button>
          <button
            className="ame-btn ame-btn-danger ame-btn-sm"
            disabled={busy || !config.matching_enabled}
            onClick={() => guard('Disable Matching', false, reason => adminMatchingService.disableMatching(reason))}
          >
            <Power size={14} /> Disable
          </button>
          <button
            className="ame-btn ame-btn-warning ame-btn-sm"
            disabled={busy || config.matching_paused}
            onClick={() => guard('Pause All Matching', false, reason => adminMatchingService.pause(reason))}
          >
            <PauseCircle size={14} /> Pause
          </button>
          <button
            className="ame-btn ame-btn-primary ame-btn-sm"
            disabled={busy || !config.matching_paused}
            onClick={() => guard('Resume Matching', false, reason => adminMatchingService.resume(reason))}
          >
            <PlayCircle size={14} /> Resume
          </button>
        </div>

        <div style={{ borderTop: '1px solid #334155', marginTop: 16, paddingTop: 8 }}>
          <div className="ame-toggle-row">
            <span className="ame-toggle-label">Semantic matching</span>
            <label className="ame-toggle">
              <input
                type="checkbox"
                checked={config.semantic_matching_enabled}
                onChange={e => onChange('semantic_matching_enabled', e.target.checked)}
              />
              <span className="ame-toggle-slider" />
            </label>
          </div>
          <div className="ame-toggle-row">
            <span className="ame-toggle-label">Supplier capacity evaluation</span>
            <label className="ame-toggle">
              <input
                type="checkbox"
                checked={config.capacity_evaluation_enabled}
                onChange={e => onChange('capacity_evaluation_enabled', e.target.checked)}
              />
              <span className="ame-toggle-slider" />
            </label>
          </div>
          <div className="ame-toggle-row">
            <span className="ame-toggle-label">Geographic evaluation</span>
            <label className="ame-toggle">
              <input
                type="checkbox"
                checked={config.geographic_evaluation_enabled}
                onChange={e => onChange('geographic_evaluation_enabled', e.target.checked)}
              />
              <span className="ame-toggle-slider" />
            </label>
          </div>
          <div className="ame-toggle-row">
            <span className="ame-toggle-label">Reputation-based ranking</span>
            <label className="ame-toggle">
              <input
                type="checkbox"
                checked={config.reputation_ranking_enabled}
                onChange={e => onChange('reputation_ranking_enabled', e.target.checked)}
              />
              <span className="ame-toggle-slider" />
            </label>
          </div>
        </div>
      </div>
    </div>
  )
}
