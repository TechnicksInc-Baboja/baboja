import { useState, useEffect, useCallback } from 'react'
import { RefreshCw, Activity } from 'lucide-react'
import { adminMatchingService } from '../../services/adminMatchingService'
import GlobalControls from './GlobalControls'
import ScoringControls from './ScoringControls'
import WaveSettingsControls from './WaveSettingsControls'
import EligibilityControls from './EligibilityControls'
import LiveMonitoring from './LiveMonitoring'
import SellerInspection from './SellerInspection'
import DemandInspection from './DemandInspection'
import AdminActionLogPanel from './AdminActionLogPanel'
import TrustControls from './TrustControls'
import SellerManagement from './SellerManagement'
import BuyerManagement from './BuyerManagement'
import AIControls from './AIControls'
import NotificationControls from './NotificationControls'
import { useReasonPrompt } from './useReasonPrompt'
import './AdminMatchingEngine.css'

interface Config {
  [key: string]: any
  enable_ai_matching: boolean
  enable_wave_notifications: boolean
  auto_match_enabled: boolean
  auto_match_min_score: string
  max_waves_per_demand: number
  wave_interval_minutes: number
  sellers_per_wave: number
  trust_score_decay_days: number
  matching_enabled: boolean
  matching_paused: boolean
  threshold_default: string
  threshold_min: string
  wave_interval_hours: number
  review_impact_weight: string
  dispute_penalty_weight: string
  fraud_penalty_weight: string
  embedding_model: string
  similarity_weight: string
  semantic_matching_enabled: boolean
  notif_push_enabled: boolean
  notif_email_enabled: boolean
  notif_rate_limit_per_hour: number
  notif_spam_mode: boolean
  // Phase 10
  capacity_evaluation_enabled: boolean
  geographic_evaluation_enabled: boolean
  reputation_ranking_enabled: boolean
  threshold_reduction: string
  reminder_policy: string
  min_threshold_policy: string
  min_trust_score: string
  require_identity_verified: boolean
  require_active_subscription: boolean
  restricted_regions: string
  budget_tolerance_percent: string
  require_capacity_data: boolean
  partial_fulfilment_default: boolean
}

interface SellerStatus {
  id: number
  seller_id: number
  suspended: boolean
  banned: boolean
  under_investigation: boolean
  whitelisted: boolean
  manual_trust_score: string | null
}

interface GlobalStatus {
  matching_enabled: boolean
  matching_paused: boolean
  active_demands: number
  sellers_scored_today: number
}

export default function AdminMatchingEngine() {
  const [config, setConfig] = useState<Config | null>(null)
  const [globalStatus, setGlobalStatus] = useState<GlobalStatus | null>(null)
  const [sellerStatuses, setSellerStatuses] = useState<SellerStatus[]>([])
  const [buyerStatuses, setBuyerStatuses] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [refreshSignal, setRefreshSignal] = useState(0)
  const [inspectDemandId, setInspectDemandId] = useState<number | null>(null)
  const { ask, view } = useReasonPrompt()

  const notify = useCallback((message: string | null, err: string | null) => {
    setSuccess(message)
    setError(err)
    if (message) setRefreshSignal(s => s + 1)
  }, [])

  const fetchAll = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [cfg, status, sellers, buyers] = await Promise.all([
        adminMatchingService.getConfig(),
        adminMatchingService.getGlobalStatus(),
        adminMatchingService.getSellerStatuses(),
        adminMatchingService.getBuyerStatuses(),
      ])
      setConfig(cfg as Config)
      setGlobalStatus(status as GlobalStatus)
      setSellerStatuses((sellers as any)?.results ?? (sellers as SellerStatus[]))
      setBuyerStatuses((buyers as any)?.results ?? (buyers as any[]))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load matching engine data')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchAll() }, [fetchAll])

  const handleConfigChange = (key: string, value: any) => {
    if (!config) return
    setConfig({ ...config, [key]: value })
  }

  const handleConfigChangeMany = (values: Record<string, any>) => {
    if (!config) return
    setConfig({ ...config, ...values })
  }

  const handleSave = () => {
    if (!config) return
    ask(
      {
        title: 'Save Matching Configuration',
        description:
          'The change (and reason) is recorded in the admin audit log. ' +
          'Enabled weights must total 100% — validated server-side.',
        requireReason: false,
        confirmLabel: 'Save configuration',
      },
      async (reason: string) => {
        setSaving(true)
        setError(null)
        setSuccess(null)
        try {
          const { id: _id, updated_at: _u, matching_paused: _p, ...payload } = config
          await adminMatchingService.updateConfig({ ...payload, reason })
          setSuccess('Configuration saved successfully')
          setRefreshSignal(s => s + 1)
          fetchAll()
        } catch (err: unknown) {
          setError(err instanceof Error ? err.message : 'Failed to save configuration')
        } finally {
          setSaving(false)
        }
      },
    )
  }

  const handleSellerAction = async (sellerId: number, action: string) => {
    try {
      await adminMatchingService.sellerAction(sellerId, action)
      setSuccess(`Seller #${sellerId} ${action} toggled`)
      fetchAll()
    } catch { setError(`Failed to ${action} seller #${sellerId}`) }
  }

  const handleBuyerAction = async (buyerId: number, action: string) => {
    try {
      await adminMatchingService.buyerAction(buyerId, action)
      setSuccess(`Buyer #${buyerId} ${action} toggled`)
      fetchAll()
    } catch { setError(`Failed to ${action} buyer #${buyerId}`) }
  }

  if (loading && !config) {
    return <div className="ame-container"><div className="ame-loading">Loading matching control centre…</div></div>
  }

  return (
    <div className="ame-container">
      {view}
      <div className="ame-header">
        <div className="ame-header-content">
          <div className="ame-header-left">
            <h1>Matching Control Centre</h1>
            <p>
              Monitor, configure and safely control the matching engine —
              without touching database records or code.
            </p>
          </div>
          <div className="ame-header-actions">
            {globalStatus && (
              <span className="ame-header-stat">
                <Activity size={13} style={{ verticalAlign: -2 }} />
                {' '}{globalStatus.active_demands} active demands ·
                {' '}{globalStatus.sellers_scored_today} sellers scored today
              </span>
            )}
            <button className="ame-refresh-btn" onClick={fetchAll} title="Refresh all data">
              <RefreshCw size={14} strokeWidth={2} />
              Refresh
            </button>
          </div>
        </div>
      </div>

      {error && <div className="ame-alert ame-alert-error">{error}</div>}
      {success && <div className="ame-alert ame-alert-success">{success}</div>}

      {config && (
        <>
          {/* ── Global engine state + AI configuration ─────────────── */}
          <div className="ame-grid">
            <GlobalControls
              config={config}
              onChange={handleConfigChange}
              adminMatchingService={adminMatchingService}
              onRefresh={fetchAll}
              onResult={notify}
            />
            <AIControls config={config} onChange={handleConfigChange} />
          </div>

          {/* ── Live monitoring (F) ────────────────────────────────── */}
          <div className="ame-card ame-full-width" style={{ marginBottom: 24 }}>
            <div className="ame-card-header">
              <h3>Live Monitoring</h3>
            </div>
            <div className="ame-card-body" style={{ paddingTop: 16 }}>
              <LiveMonitoring
                adminMatchingService={adminMatchingService}
                onInspectDemand={(demandId) => {
                  setInspectDemandId(demandId)
                  setSuccess(null)
                  setTimeout(() => {
                    document.getElementById('ame-demand-inspection')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    setInspectDemandId(null)
                  }, 350)
                }}
              />
            </div>
          </div>

          {/* ── Scoring + wave configuration (B/C) ─────────────────── */}
          <div className="ame-grid">
            <ScoringControls
              config={config}
              onChange={handleConfigChange}
              onChangeMany={handleConfigChangeMany}
            />
            <WaveSettingsControls config={config} onChange={handleConfigChange} />
          </div>

          {/* ── Eligibility (D) + trust ────────────────────────────── */}
          <div className="ame-grid">
            <EligibilityControls config={config} onChange={handleConfigChange} />
            <TrustControls
              config={config}
              onChange={handleConfigChange}
              adminMatchingService={adminMatchingService}
            />
          </div>

          <div className="ame-grid">
            <NotificationControls config={config} onChange={handleConfigChange} />
          </div>

          {/* ── Demand inspection (H) + interventions (I) ──────────── */}
          <div className="ame-card ame-full-width" id="ame-demand-inspection" style={{ marginBottom: 24 }}>
            <div className="ame-card-header">
              <h3>Demand Inspection</h3>
            </div>
            <div className="ame-card-body">
              <DemandInspection initialDemandId={inspectDemandId} />
            </div>
          </div>

          {/* ── Seller inspection (G) ──────────────────────────────── */}
          <div className="ame-card ame-full-width" style={{ marginBottom: 24 }}>
            <div className="ame-card-header">
              <h3>Seller Inspection</h3>
            </div>
            <div className="ame-card-body">
              <SellerInspection refreshSignal={refreshSignal} />
            </div>
          </div>

          {/* ── Account-level restrictions ─────────────────────────── */}
          <div className="ame-card ame-full-width" style={{ marginBottom: 24 }}>
            <div className="ame-card-header">
              <h3>Seller Account Restrictions</h3>
            </div>
            <div className="ame-card-body">
              <SellerManagement sellerStatuses={sellerStatuses} onAction={handleSellerAction} />
            </div>
          </div>

          <div className="ame-card ame-full-width" style={{ marginBottom: 24 }}>
            <div className="ame-card-header">
              <h3>Buyer Account Restrictions</h3>
            </div>
            <div className="ame-card-body">
              <BuyerManagement buyerStatuses={buyerStatuses} onAction={handleBuyerAction} />
            </div>
          </div>

          {/* ── Audit trail (I) ────────────────────────────────────── */}
          <div className="ame-card ame-full-width" style={{ marginBottom: 24 }}>
            <div className="ame-card-header">
              <h3>Admin Action Log</h3>
              <span className="ame-badge ame-badge-inactive">
                identity · action · target · reason · timestamp
              </span>
            </div>
            <div className="ame-card-body">
              <AdminActionLogPanel refreshSignal={refreshSignal} />
            </div>
          </div>

          <div className="ame-save-bar">
            <button
              className="ame-btn ame-btn-primary"
              onClick={handleSave}
              disabled={saving}
            >
              {saving ? 'Saving…' : 'Save Configuration'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
