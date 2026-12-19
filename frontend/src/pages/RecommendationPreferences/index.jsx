import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Compass, Loader2, RotateCcw, Sparkles } from 'lucide-react'
import { discoveryService } from '../../services'
import { ROUTES } from '../../utils/constants'
import './preferences.css'

const SIGNALS = [
  { key: 'detail_views', label: 'Demand views' },
  { key: 'saves', label: 'Saves' },
  { key: 'offers', label: 'Offers sent' },
  { key: 'category_selections', label: 'Category picks' },
  { key: 'searches', label: 'Searches' },
]

export default function RecommendationPreferencesPage() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setData(await discoveryService.preferences())
    } catch (err) {
      setError(err?.message || 'Could not load your recommendation preferences.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const enabled = Boolean(data?.personalisation_enabled)

  const toggle = async () => {
    if (!data || busy) return
    setBusy(true)
    setNotice(null)
    try {
      const next = await discoveryService.updatePreferences({ personalisation_enabled: !enabled })
      setData(next)
      setNotice({
        tone: 'info',
        text: next.personalisation_enabled
          ? 'Personalisation is on. New activity shapes Explore and Reels again.'
          : 'Personalisation is off. Explore and Reels use neutral ordering.',
      })
    } catch (err) {
      setNotice({ tone: 'error', text: err?.message || 'Could not update personalisation.' })
    } finally {
      setBusy(false)
    }
  }

  const reset = async () => {
    if (busy) return
    if (!window.confirm('Clear the activity used to personalise Explore and Reels? Follows, offers and orders are kept.')) return
    setBusy(true)
    setNotice(null)
    try {
      setData(await discoveryService.resetPreferences())
      setNotice({ tone: 'info', text: 'Recommendation activity cleared. Learning restarts from your next actions.' })
    } catch (err) {
      setNotice({ tone: 'error', text: err?.message || 'Could not reset recommendation preferences.' })
    } finally {
      setBusy(false)
    }
  }

  const interests = data?.interests ?? []
  const signals = data?.signals ?? {}

  return (
    <div className="page-left">
      <div className="rp-page">
        <header className="rp-head">
          <div>
            <h2 className="rp-title"><Sparkles size={22} /> Recommendation preferences</h2>
            <p className="rp-sub">
              Explore and Reels learn from what you view, save, search and offer on.
              Recent actions weigh more than old ones: interest halves every{' '}
              {data?.half_life_days ?? 14} days, and only the last{' '}
              {data?.window_days ?? 30} days count. A single action never locks you in.
            </p>
          </div>
          <Link className="rp-explore-link" to={ROUTES.EXPLORE}>
            <Compass size={15} /> Open Explore
          </Link>
        </header>

        {loading ? (
          <div className="rp-state">
            <Loader2 size={22} className="ex-spin" />
            <p>Loading your preferences…</p>
          </div>
        ) : error ? (
          <div className="rp-state">
            <p>{error}</p>
            <button type="button" className="rp-reset" onClick={load}>Try again</button>
          </div>
        ) : data ? (
          <>
            <div className="rp-grid">
              <section className="rp-card" aria-label="Personalisation">
                <div className="rp-row">
                  <div>
                    <h3>Personalised recommendations</h3>
                    <p>
                      When on, your activity adjusts the order of Explore sections and the
                      Reels feed. Turning it off stops new learning and hides your current
                      interests; nothing is deleted until you reset.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label="Personalised recommendations"
                    className={`rp-switch${enabled ? ' rp-switch--on' : ''}`}
                    onClick={toggle}
                    disabled={busy}
                  >
                    <span className="rp-switch-thumb" />
                  </button>
                </div>
                <p className="rp-meta">
                  {data.reset_at
                    ? `Last reset ${new Date(data.reset_at).toLocaleString()}`
                    : 'This account has never reset its recommendation activity.'}
                </p>
              </section>

              <section className="rp-card" aria-label="Learned interests">
                <h3>What we have learned</h3>
                {interests.length === 0 ? (
                  <p className="rp-empty">
                    No interests yet. Browse a few demands or search for something you need.
                  </p>
                ) : (
                  <div className="rp-chips">
                    {interests.map((interest) => (
                      <span className="rp-chip" key={interest.category_id}>
                        {interest.name}
                        <span className="rp-chip-score">{interest.score}</span>
                      </span>
                    ))}
                  </div>
                )}
                <div className="rp-signals">
                  {SIGNALS.map((signal) => (
                    <div className="rp-signal" key={signal.key}>
                      <span className="rp-signal-value">{signals[signal.key] ?? 0}</span>
                      <span className="rp-signal-label">{signal.label}</span>
                    </div>
                  ))}
                </div>
              </section>
            </div>

            <section className="rp-card rp-card--danger" aria-label="Reset recommendations">
              <div className="rp-row">
                <div>
                  <h3>Reset recommendation activity</h3>
                  <p>
                    Removes the views, saves, searches and event records used for
                    personalisation. Follows, offers and orders stay untouched.
                  </p>
                </div>
                <button type="button" className="rp-reset" onClick={reset} disabled={busy}>
                  <RotateCcw size={15} /> Reset
                </button>
              </div>
            </section>
          </>
        ) : null}

        {notice ? (
          <div
            className={`rp-notice${notice.tone === 'error' ? ' rp-notice--error' : ''}`}
            role={notice.tone === 'error' ? 'alert' : 'status'}
          >
            {notice.text}
          </div>
        ) : null}
      </div>
    </div>
  )
}
