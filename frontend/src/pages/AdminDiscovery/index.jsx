import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle, BarChart3, CheckCircle2, Eye, Flag, Loader2, RefreshCw,
  Save, Settings2, ShieldAlert, Trash2,
} from 'lucide-react'

import { adminDiscoveryService } from '../../services/adminDiscoveryService'
import './AdminDiscovery.css'

const TABS = [
  { key: 'settings', label: 'Ranking & availability', icon: Settings2 },
  { key: 'comparison', label: 'Ranking comparison', icon: Eye },
  { key: 'analytics', label: 'Analytics', icon: BarChart3 },
  { key: 'moderation', label: 'Moderation', icon: ShieldAlert },
]

const WEIGHT_GROUPS = [
  { key: 'feed_buyer_weights', label: 'Feed · buyers with an interest profile' },
  { key: 'feed_buyer_cold_weights', label: 'Feed · new buyers (no profile yet)' },
  { key: 'feed_seller_weights', label: 'Feed · sellers' },
  { key: 'feed_anonymous_weights', label: 'Feed · signed-out visitors' },
  { key: 'explore_weights', label: 'Explore · diverse section' },
  { key: 'story_weights', label: 'Stories' },
  { key: 'reel_weights', label: 'Reels' },
]

const FEATURE_FLAGS = [
  ['feed_enabled', 'Feed'],
  ['explore_enabled', 'Explore'],
  ['stories_enabled', 'Stories'],
  ['reels_enabled', 'Reels'],
  ['ranking_enabled', 'Ranked feed'],
  ['behavioural_personalisation_enabled', 'Behavioural personalisation'],
  ['trending_demands_enabled', 'Trending demands'],
  ['diversity_enabled', 'Diversity protection'],
  ['notifications_enabled', 'Discovery notifications'],
]

const TIMING_FIELDS = [
  ['recent_window_hours', 'Trending window (hours)'],
  ['growth_window_hours', 'Growth comparison window (hours)'],
  ['freshness_half_life_hours', 'Trending freshness half-life (hours)'],
  ['story_freshness_half_life_hours', 'Story freshness half-life (hours)'],
  ['reel_freshness_half_life_hours', 'Reel freshness half-life (hours)'],
  ['story_expiry_hours', 'Story duration (hours)'],
  ['max_trending_candidates', 'Trending candidate cap'],
  ['min_trending_engagement', 'Minimum distinct actors to trend'],
]

const DIVERSITY_FIELDS = [
  ['diversity_soft_cap', 'Soft cap per category'],
  ['diversity_penalty', 'Penalty beyond the cap'],
  ['diversity_exploration_ratio', 'Exploration share (0–1)'],
]

const REEL_FIELDS = [
  ['reel_max_upload_mb', 'Maximum video size (MB)'],
  ['reel_max_duration_seconds', 'Maximum video duration (seconds)'],
]

const VISIBILITY_FIELDS = [
  ['visibility_min_budget', 'Minimum demand budget'],
  ['visibility_max_demand_age_days', 'Maximum demand age (days, 0 = none)'],
]

const RETENTION_FIELDS = [
  ['interaction_retention_days', 'Demand interaction history (days, min 31)'],
  ['event_retention_days', 'Discovery event history (days, min 31)'],
]

function formatDate(value) {
  if (!value) return '—'
  return new Date(value).toLocaleString()
}

function Stat({ label, value, hint }) {
  return (
    <div className="ad-stat">
      <span className="ad-stat-label">{label}</span>
      <strong className="ad-stat-value">{value}</strong>
      {hint ? <span className="ad-stat-hint">{hint}</span> : null}
    </div>
  )
}

function SettingsPanel({ settings, onChange, onSave, saving }) {
  const setValue = (key, value) => onChange({ ...settings, [key]: value })
  const setWeight = (group, name, value) => {
    const next = { ...settings[group], [name]: Number(value) }
    setValue(group, next)
  }

  return (
    <div className="ad-panel">
      <section className="ad-card ad-card--availability">
        <h3>Availability</h3>
        <div className="ad-toggle-grid">
          {FEATURE_FLAGS.map(([key, label]) => (
            <label key={key} className="ad-toggle">
              <input
                type="checkbox"
                checked={Boolean(settings[key])}
                onChange={(event) => setValue(key, event.target.checked)}
              />
              <span>{label}</span>
            </label>
          ))}
          <label className="ad-field">
            <span>Ranked rollout share (0–100%)</span>
            <input
              type="number"
              min="0"
              max="100"
              step="1"
              value={settings.ranking_rollout_percent ?? 100}
              onChange={(event) => setValue(
                'ranking_rollout_percent', Number(event.target.value),
              )}
            />
          </label>
        </div>
        <p className="ad-note">
          At 0% every viewer gets the original newest-first feed. Raise the
          share gradually after reviewing the Ranking comparison tab. The Feed
          and matching keep working at any value; no data is deleted.
        </p>
      </section>

      <section className="ad-card">
        <h3>Windows and freshness</h3>
        <div className="ad-field-grid">
          {TIMING_FIELDS.map(([key, label]) => (
            <label key={key} className="ad-field">
              <span>{label}</span>
              <input
                type="number"
                min="0"
                step="1"
                value={settings[key] ?? ''}
                onChange={(event) => setValue(key, Number(event.target.value))}
              />
            </label>
          ))}
        </div>
      </section>

      <section className="ad-card">
        <h3>Diversity</h3>
        <div className="ad-field-grid">
          {DIVERSITY_FIELDS.map(([key, label]) => (
            <label key={key} className="ad-field">
              <span>{label}</span>
              <input
                type="number"
                min="0"
                step="0.1"
                value={settings[key] ?? ''}
                onChange={(event) => setValue(key, Number(event.target.value))}
              />
            </label>
          ))}
        </div>
      </section>

      <section className="ad-card">
        <h3>Ranking weights</h3>
        <p className="ad-note">
          Groups are normalised on save, so they do not have to add up to exactly 1.
          Every factor must have a value.
        </p>
        <div className="ad-weight-groups">
          {WEIGHT_GROUPS.map(({ key, label }) => (
            <div key={key} className="ad-weight-group">
              <h4>{label}</h4>
              <div className="ad-weight-grid">
                {Object.entries(settings[key] || {}).map(([name, value]) => (
                  <label key={name} className="ad-field">
                    <span>{name.replace(/_/g, ' ')}</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={value}
                      onChange={(event) => setWeight(key, name, event.target.value)}
                    />
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="ad-card">
        <h3>Reel uploads</h3>
        <div className="ad-field-grid">
          {REEL_FIELDS.map(([key, label]) => (
            <label key={key} className="ad-field">
              <span>{label}</span>
              <input
                type="number"
                min="1"
                step="1"
                value={settings[key] ?? ''}
                onChange={(event) => setValue(key, Number(event.target.value))}
              />
            </label>
          ))}
          <label className="ad-field">
            <span>Allowed formats (comma separated)</span>
            <input
              type="text"
              value={(settings.reel_allowed_video_formats || []).join(', ')}
              onChange={(event) => setValue(
                'reel_allowed_video_formats',
                event.target.value.split(',').map((item) => item.trim()).filter(Boolean),
              )}
            />
          </label>
        </div>
      </section>

      <section className="ad-card">
        <h3>Discovery visibility</h3>
        <div className="ad-field-grid">
          {VISIBILITY_FIELDS.map(([key, label]) => (
            <label key={key} className="ad-field">
              <span>{label}</span>
              <input
                type="number"
                min="0"
                step="1"
                value={settings[key] ?? ''}
                onChange={(event) => setValue(key, Number(event.target.value))}
              />
            </label>
          ))}
        </div>
      </section>

      <section className="ad-card">
        <h3>History retention</h3>
        <p className="ad-note">
          Raw interactions and events older than this are purged nightly. The
          minimum is 31 days because ranking reads the last 30 days.
        </p>
        <div className="ad-field-grid">
          {RETENTION_FIELDS.map(([key, label]) => (
            <label key={key} className="ad-field">
              <span>{label}</span>
              <input
                type="number"
                min="31"
                step="1"
                value={settings[key] ?? ''}
                onChange={(event) => setValue(key, Number(event.target.value))}
              />
            </label>
          ))}
        </div>
      </section>

      <div className="ad-actions">
        <button type="button" className="ad-btn" onClick={onSave} disabled={saving}>
          {saving ? <Loader2 size={15} className="ad-spin" /> : <Save size={15} />}
          {saving ? 'Saving…' : 'Save settings'}
        </button>
      </div>
    </div>
  )
}

function AnalyticsPanel({ report, days, onDaysChange, loading, onRefresh }) {
  return (
    <div className="ad-panel">
      <div className="ad-toolbar">
        <label className="ad-field ad-field--inline">
          <span>Window (days)</span>
          <input
            type="number"
            min="1"
            max="365"
            value={days}
            onChange={(event) => onDaysChange(Number(event.target.value))}
          />
        </label>
        <button type="button" className="ad-btn ad-btn--ghost" onClick={onRefresh}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      {loading ? <p className="ad-note">Loading analytics…</p> : null}
      {!loading && !report ? <p className="ad-note">No analytics loaded.</p> : null}

      {report ? (
        <>
          <div className="ad-stats">
            <Stat
              label="Active buyer demands"
              value={report.active_buyer_demands.total}
              hint={`${report.active_buyer_demands.impressed} impressed`}
            />
            <Stat label="Feed impressions" value={report.impressions.feed} />
            <Stat label="Explore impressions" value={report.impressions.explore} />
            <Stat label="Demand-detail views" value={report.demand_detail_views} />
            <Stat
              label="Story views"
              value={report.story_views.views}
              hint={`${report.story_views.impressions} impressions`}
            />
            <Stat
              label="Reel views"
              value={report.reel_views.views}
              hint={`${report.reel_views.impressions} impressions`}
            />
            <Stat label="Saves" value={report.saves.total} />
            <Stat label="Shares" value={report.shares.total} />
            <Stat
              label="Demand → offer"
              value={`${report.demand_to_offer.conversion_rate}%`}
              hint={`${report.demand_to_offer.demands_with_offers} of ${report.demand_to_offer.demands_impressed} demands`}
            />
            <Stat
              label="Offer acceptance"
              value={`${report.offer_acceptance.rate}%`}
              hint={`${report.offer_acceptance.accepted} of ${report.offer_acceptance.offers} offers`}
            />
            <Stat
              label="Completed orders"
              value={report.completed_orders.on_impressed_demands}
              hint={`${report.completed_orders.impression_before_completion} impressed before completion`}
            />
          </div>

          <div className="ad-attribution">
            <AlertTriangle size={15} />
            <span>{report.attribution_note}</span>
          </div>

          {[['by_category', 'category'], ['by_location', 'location']].map(([key, label]) => (
            <section key={key} className="ad-card">
              <h3>Discovery performance by {label}</h3>
              {report[key].length === 0 ? (
                <p className="ad-note">No impressed demands in this window.</p>
              ) : (
                <div className="ad-table-wrap">
                  <table className="ad-table">
                    <thead>
                      <tr>
                        <th>{label}</th>
                        <th>Demands</th>
                        <th>Impressions</th>
                        <th>Engagement</th>
                        <th>Offers</th>
                        <th>Offer rate</th>
                        <th>Completed</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report[key].map((row) => (
                        <tr key={row[label]}>
                          <td>{row[label]}</td>
                          <td>{row.demands}</td>
                          <td>{row.impressions}</td>
                          <td>{row.interactions}</td>
                          <td>{row.offers}</td>
                          <td>{row.offer_rate}%</td>
                          <td>{row.completed_orders}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ))}
        </>
      ) : null}
    </div>
  )
}

function ReportsList({ reports, onAction, busyId }) {
  if (!reports.length) {
    return <p className="ad-note">No reports to review.</p>
  }
  return (
    <div className="ad-list">
      {reports.map((report) => (
        <article key={`${report.content}-${report.id}`} className="ad-list-row">
          <div className="ad-list-main">
            <span className="ad-badge">{report.content}</span>
            <strong>{report.target.label}</strong>
            <span className="ad-muted">
              {report.reason} · reported by {report.reporter} · {formatDate(report.created_at)}
            </span>
            {report.details ? <p className="ad-muted">{report.details}</p> : null}
            <span className="ad-muted">
              Demand: {report.target.demand_title} ({report.target.demand_status})
            </span>
          </div>
          <div className="ad-list-actions">
            <button
              type="button"
              className="ad-btn ad-btn--ghost"
              disabled={busyId === `${report.content}-${report.id}`}
              onClick={() => onAction(report, 'dismiss')}
            >
              <CheckCircle2 size={14} /> Dismiss
            </button>
            <button
              type="button"
              className="ad-btn ad-btn--danger"
              disabled={busyId === `${report.content}-${report.id}`}
              onClick={() => onAction(report, 'remove')}
            >
              <Trash2 size={14} /> Remove media
            </button>
          </div>
        </article>
      ))}
    </div>
  )
}

function ModerationPanel() {
  const [reports, setReports] = useState([])
  const [unavailable, setUnavailable] = useState(null)
  const [suspicious, setSuspicious] = useState(null)
  const [status, setStatus] = useState('pending')
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState('')
  const [busyContent, setBusyContent] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [reportData, unavailableData, suspiciousData] = await Promise.all([
        adminDiscoveryService.getReports({ content: 'all', status }),
        adminDiscoveryService.getUnavailable(),
        adminDiscoveryService.getSuspiciousEngagement(30),
      ])
      setReports(reportData?.results ?? [])
      setUnavailable(unavailableData)
      setSuspicious(suspiciousData)
    } catch (err) {
      setError(err?.message || 'Could not load moderation data.')
    } finally {
      setLoading(false)
    }
  }, [status])

  useEffect(() => { load() }, [load])

  const actOnContent = async (row, action) => {
    const key = `${row.content}-${row.id}`
    setBusyContent(key)
    setError('')
    try {
      await adminDiscoveryService.contentAction(row.content, row.id, { action })
      await load()
    } catch (err) {
      setError(err?.message || 'Could not update this content.')
    } finally {
      setBusyContent('')
    }
  }

  const review = async (report, action) => {
    const key = `${report.content}-${report.id}`
    setBusyId(key)
    setError('')
    try {
      await adminDiscoveryService.reviewReport(report.content, report.id, { action })
      await load()
    } catch (err) {
      setError(err?.message || 'Could not update this report.')
    } finally {
      setBusyId('')
    }
  }

  return (
    <div className="ad-panel">
      <div className="ad-toolbar">
        <label className="ad-field ad-field--inline">
          <span>Show</span>
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="pending">Pending</option>
            <option value="reviewed">Reviewed</option>
            <option value="actioned">Actioned</option>
            <option value="">All</option>
          </select>
        </label>
        <button type="button" className="ad-btn ad-btn--ghost" onClick={load}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      {error ? <div className="ad-error">{error}</div> : null}
      {loading ? <p className="ad-note">Loading moderation data…</p> : null}

      {!loading ? (
        <>
          <section className="ad-card">
            <h3><Flag size={16} /> Reported content</h3>
            <ReportsList reports={reports} onAction={review} busyId={busyId} />
          </section>

          <section className="ad-card">
            <h3><Eye size={16} /> Content linked to unavailable demands</h3>
            {unavailable?.results?.length ? (
              <div className="ad-table-wrap">
                <table className="ad-table">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Creator</th>
                      <th>Demand</th>
                      <th>Status</th>
                      <th>Reasons</th>
                      <th>Created</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unavailable.results.map((row) => (
                      <tr key={`${row.content}-${row.id}`}>
                        <td>{row.content}</td>
                        <td>{row.creator}</td>
                        <td>{row.demand_title}</td>
                        <td>{row.demand_status}</td>
                        <td>{row.reasons.join(', ')}</td>
                        <td>{formatDate(row.created_at)}</td>
                        <td>
                          {row.moderation_status === 'suspended' ? (
                            <span className="ad-muted">Suspended</span>
                          ) : (
                            <button
                              type="button"
                              className="ad-btn ad-btn--danger"
                              disabled={busyContent === `${row.content}-${row.id}`}
                              onClick={() => actOnContent(row, 'suspend')}
                            >
                              Suspend
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="ad-note">Every promoted Story and Reel links to a current demand.</p>}
          </section>

          <section className="ad-card">
            <h3><AlertTriangle size={16} /> Suspicious engagement</h3>
            <p className="ad-note">{suspicious?.note}</p>
            {suspicious?.reels?.length ? (
              <div className="ad-table-wrap">
                <table className="ad-table">
                  <thead>
                    <tr>
                      <th>Reel</th>
                      <th>Creator</th>
                      <th>Views</th>
                      <th>Completion</th>
                      <th>Avg watch</th>
                      <th>Flags</th>
                    </tr>
                  </thead>
                  <tbody>
                    {suspicious.reels.map((row) => (
                      <tr key={row.id}>
                        <td>#{row.id}</td>
                        <td>{row.creator}</td>
                        <td>{row.views}</td>
                        <td>{row.completion_rate}%</td>
                        <td>{row.average_watched_ms} ms</td>
                        <td>{row.flags.join(', ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="ad-note">No Reels currently look suspicious.</p>}
            {suspicious?.stories?.map((row) => (
              <p key={row.id} className="ad-muted">
                Story #{row.id} by {row.creator}: {row.views} views, no reactions.
              </p>
            ))}
          </section>
        </>
      ) : null}
    </div>
  )
}

function ComparisonPanel() {
  const [data, setData] = useState(null)
  const [tab, setTab] = useState('for-you')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    setLoading(true)
    setError('')
    adminDiscoveryService.compareRanking({ tab, limit: 10 })
      .then((payload) => setData(payload))
      .catch((err) => setError(err?.message || 'Could not load the ranking comparison.'))
      .finally(() => setLoading(false))
  }, [tab])

  useEffect(() => { load() }, [load])

  return (
    <div className="ad-panel">
      <div className="ad-toolbar">
        <label className="ad-field ad-field--inline">
          <span>Feed tab</span>
          <select value={tab} onChange={(event) => setTab(event.target.value)}>
            <option value="for-you">For You</option>
            <option value="following">Following</option>
            <option value="nearby">Nearby</option>
            <option value="latest">Latest</option>
          </select>
        </label>
        <button type="button" className="ad-btn ad-btn--ghost" onClick={load}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      {loading ? <p className="ad-note">Building comparison…</p> : null}
      {error ? <div className="ad-error" role="alert">{error}</div> : null}

      {!loading && data ? (
        <>
          <div className="ad-stats">
            <Stat
              label="Served mode"
              value={data.served_mode}
              hint={`${data.rollout_percent}% rollout`}
            />
            <Stat label="Candidates" value={data.candidate_count} />
            <Stat
              label="Overlap @10"
              value={`${Math.round(data.metrics.overlap_at_10 * 100)}%`}
            />
            <Stat
              label="Overlap @25"
              value={`${Math.round(data.metrics.overlap_at_25 * 100)}%`}
            />
            <Stat label="Positions changed" value={data.metrics.rank_changed} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
            {[
              ['legacy', 'Original (newest first)'],
              ['ranked', 'Ranked'],
            ].map(([key, label]) => (
              <section key={key} className="ad-card">
                <h3>{label}</h3>
                {data[key].length === 0 ? (
                  <p className="ad-note">No eligible demands for this view.</p>
                ) : (
                  <ol style={{ paddingLeft: 18, margin: 0 }}>
                    {data[key].map((row) => (
                      <li key={row.id} style={{ marginBottom: 6 }}>{row.title}</li>
                    ))}
                  </ol>
                )}
              </section>
            ))}
          </div>

          <p className="ad-note">
            Read-only preview using the same live candidates and eligibility
            rules as the real Feed. Nothing here is cached or served to buyers
            or sellers.
          </p>
        </>
      ) : null}
    </div>
  )
}

export default function AdminDiscovery() {
  const [tab, setTab] = useState('settings')
  const [settings, setSettings] = useState(null)
  const [analytics, setAnalytics] = useState(null)
  const [days, setDays] = useState(30)
  const [loading, setLoading] = useState(true)
  const [analyticsLoading, setAnalyticsLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => {
    let active = true
    adminDiscoveryService.getSettings()
      .then((data) => { if (active) setSettings(data) })
      .catch((err) => { if (active) setError(err?.message || 'Could not load discovery settings.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const loadAnalytics = useCallback(() => {
    setAnalyticsLoading(true)
    setError('')
    adminDiscoveryService.getAnalytics(days)
      .then((data) => setAnalytics(data))
      .catch((err) => setError(err?.message || 'Could not load analytics.'))
      .finally(() => setAnalyticsLoading(false))
  }, [days])

  useEffect(() => {
    if (tab === 'analytics' && !analytics) loadAnalytics()
  }, [tab, analytics, loadAnalytics])

  const save = async () => {
    if (!settings) return
    setSaving(true)
    setError('')
    setSuccess('')
    try {
      const payload = { ...settings }
      delete payload.id
      delete payload.updated_at
      const saved = await adminDiscoveryService.updateSettings(payload)
      setSettings(saved)
      setSuccess('Discovery settings saved.')
    } catch (err) {
      setError(err?.message || 'Could not save discovery settings.')
    } finally {
      setSaving(false)
    }
  }

  let body = null
  if (loading) {
    body = <p className="ad-note">Loading discovery controls…</p>
  } else if (tab === 'settings' && settings) {
    body = (
      <SettingsPanel
        settings={settings}
        onChange={setSettings}
        onSave={save}
        saving={saving}
      />
    )
  } else if (tab === 'comparison') {
    body = <ComparisonPanel />
  } else if (tab === 'analytics') {
    body = (
      <AnalyticsPanel
        report={analytics}
        days={days}
        onDaysChange={(value) => { setDays(value); setAnalytics(null) }}
        loading={analyticsLoading}
        onRefresh={() => setAnalytics(null)}
      />
    )
  } else if (tab === 'moderation') {
    body = <ModerationPanel />
  }

  return (
    <div className="ad-page">
      <header className="ad-header">
        <div>
          <h1>Discovery controls</h1>
          <p>Ranking, availability, moderation and performance for Feed, Explore, Stories and Reels.</p>
        </div>
      </header>

      <nav className="ad-tabs" role="tablist" aria-label="Discovery admin sections">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`ad-tab${tab === key ? ' ad-tab--active' : ''}`}
            onClick={() => setTab(key)}
          >
            <Icon size={15} /> {label}
          </button>
        ))}
      </nav>

      {error ? <div className="ad-error" role="alert">{error}</div> : null}
      {success ? <div className="ad-success" role="status">{success}</div> : null}

      {body}
    </div>
  )
}
