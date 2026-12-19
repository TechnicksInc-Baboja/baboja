import { useState, useEffect, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { Save, RefreshCw, ShieldCheck, Award, Camera, User as UserIcon, UserPlus, UserCheck } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { useRightPanel } from '../../context/RightPanelContext'
import { authService, buyerRequestService, followService, trustService } from '../../services'
import { formatCurrency } from '../../utils/helpers'
import SupplierProfileSection from './SupplierProfileSection'

const EMPTY_FORM = {
  first_name: '', last_name: '', bio: '', business_name: '', business_description: '',
}

// The editable form is only ever populated from a profile the API returned.
// A failed load must show an error instead of sample data, otherwise a
// transient outage plus "Save" would overwrite the real account.
function formFromProfile(user) {
  return {
    first_name: user.first_name ?? '',
    last_name: user.last_name ?? '',
    bio: user.buyer_profile?.bio ?? '',
    business_name: user.seller_profile?.business_name ?? '',
    business_description: user.seller_profile?.business_description ?? '',
  }
}

const asText = (value) => (value == null ? '' : String(value))
const isSame = (a, b) => asText(a) === asText(b)

const STATUS_STYLES = {
  open:      { bg: '#F0FDF4', color: '#16A34A', label: 'Open' },
  matched:   { bg: '#EFF6FF', color: '#2563EB', label: 'Matched' },
  accepted:  { bg: '#EFF6FF', color: '#2563EB', label: 'Accepted' },
  completed: { bg: '#F8F9FA', color: '#6C757D', label: 'Completed' },
  cancelled: { bg: '#FEF2F2', color: '#DC2626', label: 'Cancelled' },
}

const trustColorFor = (score) => {
  if (score == null) return '#6C757D'
  if (score >= 70) return '#16A34A'
  if (score >= 40) return '#F59E0B'
  return '#DC2626'
}

function formatDate(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  const now = new Date()
  const diffDays = Math.floor((now - d) / 86400000)
  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Yesterday'
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

const REQUEST_HISTORY_LIMIT = 5
const FOLLOWER_PREVIEW_LIMIT = 5

function RequestHistory({ requests }) {
  const nav = useNavigate()
  if (requests.length === 0) {
    return (
      <p style={{ color: 'var(--gray-500)', fontSize: 13, margin: 0 }}>
        You have not posted any requests yet.
      </p>
    )
  }
  return (
    <div className="pf-request-list">
      {requests.map((r) => {
        const st = STATUS_STYLES[r.status] ?? STATUS_STYLES.open
        return (
          <div key={r.id} className="pf-request-item" onClick={() => nav(`/buyer-requests/${r.id}`)}>
            <span className="pf-request-title">{r.title}</span>
            <div className="pf-request-meta">
              <span style={{ fontSize: 12, color: 'var(--gray-400)' }}>
                {r.budget != null && r.budget !== '' ? formatCurrency(r.budget) : '—'}
              </span>
              <span style={{ fontSize: 11.5, color: 'var(--gray-400)' }}>{formatDate(r.created_at)}</span>
              <span className="pf-request-badge" style={{ background: st.bg, color: st.color }}>{st.label}</span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function FollowersCard({ kind, followers, total, busyId, onFollowBack, nav }) {
  const buyerView = kind === 'buyer'
  const profilePath = (person) => `/${buyerView ? 'sellers' : 'buyers'}/${person.id}/profile`
  const followerCount = total ?? followers.length
  return (
    <div className="pf-card">
      <h3 className="pf-section-title">
        {buyerView ? 'Sellers following you' : 'Buyers following you'} ({followerCount})
      </h3>
      {followers.length === 0 ? (
        <p style={{ color: 'var(--gray-500)', fontSize: 13, margin: 0 }}>
          {buyerView
            ? 'No sellers follow you yet. Sellers follow buyers from demand cards.'
            : 'No buyers follow you yet.'}
        </p>
      ) : (
        <div className="sp-followers-list">
          {followers.map((person) => (
            <div className="sp-follower-row" key={person.id}>
              <button
                type="button"
                className="sp-follower-avatar"
                onClick={() => nav(profilePath(person))}
                aria-label={`View ${person.name}'s profile`}
              >
                {person.avatar
                  ? <img src={person.avatar} alt={person.name} />
                  : (person.name || '?').charAt(0).toUpperCase()}
              </button>
              <div className="sp-follower-info">
                <span className="sp-follower-name">{person.name}</span>
                {person.is_verified && (
                  <span className="sp-badge sp-badge--verified">
                    <ShieldCheck size={10} /> Verified
                  </span>
                )}
              </div>
              {buyerView && (
                <button
                  type="button"
                  className={`sp-follow-back-btn${person.is_following ? ' sp-follow-back-btn--active' : ''}`}
                  onClick={() => onFollowBack(person)}
                  disabled={busyId === person.id}
                  aria-pressed={person.is_following}
                >
                  {person.is_following ? <UserCheck size={14} /> : <UserPlus size={14} />}
                  {person.is_following ? 'Following' : 'Follow back'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <a
        className="pf-view-all-link"
        href="/followers"
        onClick={(e) => { e.preventDefault(); nav('/followers') }}
      >
        View all followers →
      </a>
    </div>
  )
}

export default function ProfilePage() {
  const nav = useNavigate()
  const { user: ctxUser, updateUser, setUser } = useApp()

  // `profile` is only ever a server-confirmed user. Never seed it with demo
  // data: `handleSave` writes through to the real account.
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [saveNote, setSaveNote] = useState('')
  const [form, setForm] = useState(EMPTY_FORM)
  const [, setUploading] = useState(false)
  const [avatarPreview, setAvatarPreview] = useState(null)
  const fileInputRef = useRef(null)
  // null = not loaded yet; the UI shows "—" rather than claiming a score of 0.
  const [trustScore, setTrustScore] = useState(null)
  const [trustError, setTrustError] = useState(false)
  const [myRequests, setMyRequests] = useState([])
  const [requestTotal, setRequestTotal] = useState(null)
  const [followers, setFollowers] = useState([])
  const [followerTotal, setFollowerTotal] = useState(null)
  const [followerBusyId, setFollowerBusyId] = useState(null)

  // `keepCurrent` is used after a save: a failed refresh must not throw away
  // the profile we already loaded (the save itself may have succeeded).
  const loadProfile = useCallback(async ({ keepCurrent = false } = {}) => {
    if (!keepCurrent) {
      setLoading(true)
      setLoadError(null)
      setSaveError(null)
      setSaveNote('')
    }
    try {
      const data = await authService.getMe()
      const u = data?.user ?? data
      // A malformed or empty response is a failure, not an empty profile.
      if (!u?.id) throw new Error('Your profile could not be loaded.')
      setProfile(u)
      setForm(formFromProfile(u))
      setLoadError(null)
      return true
    } catch (err) {
      if (!keepCurrent) {
        setProfile(null)
        setForm(EMPTY_FORM)
        setLoadError(err?.message || 'Could not load your profile.')
      }
      return false
    } finally {
      if (!keepCurrent) setLoading(false)
    }
  }, [])

  useEffect(() => { loadProfile() }, [loadProfile])

  useEffect(() => {
    if (!profile?.id) return undefined
    let cancelled = false
    trustService.getMyScore()
      .then((data) => {
        if (cancelled) return
        const score = Number(data?.score)
        setTrustScore(Number.isFinite(score) ? Math.min(Math.max(score, 0), 100) : 0)
        setTrustError(false)
      })
      .catch(() => {
        if (cancelled) return
        // A network failure is not a score of 0: leave it unknown and say so.
        setTrustScore(null)
        setTrustError(true)
      })
    return () => { cancelled = true }
  }, [profile?.id])

  useEffect(() => {
    if (!profile?.is_buyer) return undefined
    let cancelled = false
    buyerRequestService.list({ buyer: 'me', page_size: REQUEST_HISTORY_LIMIT, ordering: '-created_at' })
      .then((res) => {
        if (cancelled) return
        const items = Array.isArray(res) ? res : (res?.results ?? [])
        setMyRequests(items.slice(0, REQUEST_HISTORY_LIMIT))
        setRequestTotal(Array.isArray(res) ? items.length : (res?.count ?? items.length))
      })
      .catch(() => { if (!cancelled) setMyRequests([]) })
    return () => { cancelled = true }
  }, [profile?.id, profile?.is_buyer])

  useEffect(() => {
    if (!profile?.id) return undefined
    const request = profile.is_buyer
      ? followService.buyerFollowers(profile.id, { page_size: FOLLOWER_PREVIEW_LIMIT })
      : profile.is_seller
        ? followService.sellerFollowers(profile.id, { page_size: FOLLOWER_PREVIEW_LIMIT })
        : null
    if (!request) return undefined
    let cancelled = false
    request
      .then((res) => {
        if (cancelled) return
        const rows = Array.isArray(res) ? res : (res?.results ?? [])
        setFollowers(rows.slice(0, FOLLOWER_PREVIEW_LIMIT))
        setFollowerTotal(Array.isArray(res) ? rows.length : (res?.count ?? rows.length))
      })
      .catch(() => {
        if (cancelled) return
        setFollowers([])
        setFollowerTotal(null)
      })
    return () => { cancelled = true }
  }, [profile?.id, profile?.is_buyer, profile?.is_seller])

  const handleFollowBack = async (person) => {
    if (followerBusyId) return
    setFollowerBusyId(person.id)
    try {
      const res = await followService.toggle(person.id)
      const following = res?.following ?? !person.is_following
      setFollowers((rows) => rows.map((row) => (
        row.id === person.id ? { ...row, is_following: following } : row
      )))
    } catch (err) {
      console.warn('Follow back failed', err.message)
    } finally {
      setFollowerBusyId(null)
    }
  }

  const { setPanelContent } = useRightPanel()

  useEffect(() => {
    if (!profile) return
    if (profile.is_buyer) {
      setPanelContent(
        <div className="pf-card" style={{ flex: 1 }}>
          <h3 className="pf-section-title">Request History</h3>
          <RequestHistory requests={myRequests} />
          {requestTotal != null && requestTotal > myRequests.length && (
            <p style={{ fontSize: 12, color: 'var(--gray-500)', margin: '6px 0 0' }}>
              Showing latest {myRequests.length} of {requestTotal} requests.
            </p>
          )}
          <a className="pf-view-all-link" href="/buyer-requests" onClick={(e) => { e.preventDefault(); nav('/buyer-requests') }}>
            View all requests →
          </a>
        </div>,
        'page-right--panels',
        'Request History',
        true
      )
    } else if (profile.is_seller) {
      setPanelContent(
        <div className="pf-card">
          <h3 className="pf-section-title">Seller Standing</h3>
          <div className="pf-trust-row">
            <Award size={18} color={trustColorFor(trustScore)} strokeWidth={1.8} />
            <span className="pf-trust-label">Trust Score</span>
            <span className="pf-trust-value">{trustScore == null ? '—' : trustScore.toFixed(0)}</span>
            <div className="pf-trust-bar-wrap">
              <div className="pf-trust-bar-fill" style={{ width: `${trustScore ?? 0}%`, background: trustColorFor(trustScore) }} />
            </div>
          </div>
          {trustError && <p className="pf-supplier-error">Trust score is unavailable right now.</p>}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <ShieldCheck size={16} color={profile?.seller_profile?.verification_status === 'verified' ? '#16A34A' : '#D97706'} strokeWidth={1.8} />
            <span style={{ fontSize: 13, color: 'var(--gray-600)', fontWeight: 600 }}>Verification</span>
            <span className={`pf-verification-badge pf-verification-badge--${profile?.seller_profile?.verification_status ?? 'pending'}`}>
              {(profile?.seller_profile?.verification_status ?? 'pending').charAt(0).toUpperCase() + (profile?.seller_profile?.verification_status ?? 'pending').slice(1)}
            </span>
          </div>
        </div>,
        'page-right--panels',
        'Seller Standing',
        true
      )
    } else {
      setPanelContent(null)
    }
    return () => setPanelContent(null)
  }, [profile, setPanelContent, nav, trustScore, trustError, myRequests, requestTotal])

  const handleChange = (field) => (e) => {
    setForm((prev) => ({ ...prev, [field]: e.target.value }))
  }

  const handleSave = async () => {
    // Hard guard: without a loaded server profile we cannot know the current
    // values, so nothing may be written back.
    if (!profile?.id || loadError) return
    setSaving(true)
    setSaveError(null)
    setSaveNote('')
    try {
      // Only send fields the user actually changed. Untouched values stay
      // server-owned, so a stale form cannot clobber them.
      const nameChanged =
        !isSame(form.first_name, profile.first_name) ||
        !isSame(form.last_name, profile.last_name)
      if (nameChanged) {
        const updated = await updateUser({ first_name: form.first_name, last_name: form.last_name })
        if (updated?.id) setProfile((prev) => ({ ...(prev ?? {}), ...updated }))
      }

      if (profile.is_buyer) {
        if (!isSame(form.bio, profile.buyer_profile?.bio)) {
          await authService.updateBuyerProfile({ bio: form.bio })
        }
      } else if (profile.is_seller) {
        const businessChanged =
          !isSame(form.business_name, profile.seller_profile?.business_name) ||
          !isSame(form.business_description, profile.seller_profile?.business_description)
        if (businessChanged) {
          await authService.updateSellerProfile({
            business_name: form.business_name,
            business_description: form.business_description,
          })
        }
      }
      // Staff/neutral accounts have neither a buyer nor a seller profile, so
      // only the name fields above apply; calling either endpoint would 403.

      const refreshed = await loadProfile({ keepCurrent: true })
      setSaveNote(refreshed ? 'Changes saved.' : 'Changes saved, but we could not refresh your profile.')
    } catch (err) {
      setSaveError(err?.message ?? 'Failed to save profile')
    } finally {
      setSaving(false)
    }
  }

  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const fd = new FormData()
    fd.append('avatar', file)
    setUploading(true)
    try {
      const data = await authService.uploadAvatar(fd)
      const u = data.user ?? data
      const updated = { ...(ctxUser ?? profile ?? {}), avatar: u.avatar }
      setProfile(prev => ({ ...prev, ...u }))
      setUser(updated)
      localStorage.setItem('rd_user', JSON.stringify(updated))
      setAvatarPreview(URL.createObjectURL(file))
    } catch (err) {
      alert(err.message ?? 'Avatar upload failed')
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  if (loading) {
    return (
      <div className="br-loading" style={{ flex: 1 }}><div className="br-spinner" /><span>Loading profile…</span></div>
    )
  }

  if (!profile) {
    return (
      <div className="br-error" style={{ flex: 1, justifyContent: 'center' }}>
        <UserIcon size={44} strokeWidth={1.5} />
        <p>{loadError ?? 'Could not load your profile.'}</p>
        <p style={{ color: 'var(--gray-500)', fontSize: 13 }}>
          Your saved details have not been changed. Please try again.
        </p>
        <button className="br-retry-btn" onClick={() => loadProfile()}>
          <RefreshCw size={14} /> Retry
        </button>
      </div>
    )
  }

  const isBuyer = profile.is_buyer
  const isSeller = profile.is_seller === true
  const sellerProf = profile.seller_profile
  const trustColor = trustColorFor(trustScore)

  return (
    <div className="pf-page">
      <div className="pf-layout">
        {/* ── Left panel: user info ── */}
        <div className="pf-left">
          <div className="pf-card">
            <div className="pf-avatar-section">
              <div className="pf-avatar-wrap" onClick={() => fileInputRef.current?.click()}>
                <div className="pf-avatar" style={{ background: isBuyer ? '#16A34A' : '#FF6B35', overflow: 'hidden' }}>
                  {avatarPreview || profile.avatar ? (
                    <img src={avatarPreview ?? profile.avatar} alt="avatar" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    (form.first_name || form.last_name || profile.email || '?').charAt(0).toUpperCase()
                  )} 
                </div>
                <div className="pf-avatar-badge">
                  <Camera size={12} strokeWidth={2.5} />
                </div>
                <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={handleAvatarChange} />
              </div>
              <div className="pf-avatar-info">
                <h2>{form.first_name || form.last_name ? `${form.first_name} ${form.last_name}`.trim() : 'User'}</h2>
                <p>{profile.email}</p>
              </div>
            </div>
          </div>

          <div className="pf-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <span className={`pf-role-badge ${isBuyer ? 'pf-role-badge--buyer' : 'pf-role-badge--seller'}`}>
                <UserIcon size={12} strokeWidth={2.5} />
                {isBuyer ? 'Buyer' : isSeller ? 'Seller' : profile.is_staff ? 'Staff' : 'Account'}
              </span>
            </div>

            <div className="pf-field">
              <span className="pf-field-label">First Name</span>
              <input className="pf-input" value={form.first_name} onChange={handleChange('first_name')} placeholder="First name" />
            </div>

            <div className="pf-field">
              <span className="pf-field-label">Last Name</span>
              <input className="pf-input" value={form.last_name} onChange={handleChange('last_name')} placeholder="Last name" />
            </div>

            <div className="pf-field">
              <span className="pf-field-label">Email</span>
              <input className="pf-input" value={profile.email} disabled />
            </div>
          </div>
        </div>

        {/* ── Right panel: role-specific ── */}
        <div className="pf-right">
          {isBuyer ? (
            <>
              {/* ── Buyer: Bio ── */}
              <div className="pf-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <h3 className="pf-section-title">Bio</h3>
                <textarea className="pf-textarea" value={form.bio} onChange={handleChange('bio')} placeholder="Tell sellers about yourself…" rows={4} />
                {saveError && <p className="pf-supplier-error">{saveError}</p>}
                {saveNote && <p className="pf-save-note">{saveNote}</p>}
                <button className="pf-save-btn" onClick={handleSave} disabled={saving}>
                  <Save size={15} /> {saving ? 'Saving…' : 'Save Changes'}
                </button>
              </div>

              <FollowersCard
                kind="buyer"
                followers={followers}
                total={followerTotal}
                busyId={followerBusyId}
                onFollowBack={handleFollowBack}
                nav={nav}
              />

              {/* ── Buyer: Request History ── */}
              <div className="pf-card pf-history-card" style={{ flex: 1 }}>
                <h3 className="pf-section-title">Request History</h3>
                <RequestHistory requests={myRequests} />
                {requestTotal != null && requestTotal > myRequests.length && (
                  <p style={{ fontSize: 12, color: 'var(--gray-500)', margin: '6px 0 0' }}>
                    Showing latest {myRequests.length} of {requestTotal} requests.
                  </p>
                )}
                <a className="pf-view-all-link" href="/buyer-requests" onClick={(e) => { e.preventDefault(); nav('/buyer-requests') }}>
                  View all requests →
                </a>
              </div>
            </>
          ) : isSeller ? (
            <>
              {/* ── Seller: Business Name + Bio ── */}
              <div className="pf-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <h3 className="pf-section-title">Business Info</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div className="pf-field">
                    <span className="pf-field-label">Business Name</span>
                    <input className="pf-input" value={form.business_name} onChange={handleChange('business_name')} placeholder="Your business name" />
                  </div>
                  <div className="pf-field">
                    <span className="pf-field-label">Description</span>
                    <textarea className="pf-textarea" value={form.business_description} onChange={handleChange('business_description')} placeholder="Describe your business…" rows={4} />
                  </div>
                </div>
                {saveError && <p className="pf-supplier-error">{saveError}</p>}
                {saveNote && <p className="pf-save-note">{saveNote}</p>}
                <button className="pf-save-btn" onClick={handleSave} disabled={saving}>
                  <Save size={15} /> {saving ? 'Saving…' : 'Save Changes'}
                </button>
              </div>

              <FollowersCard
                kind="seller"
                followers={followers}
                total={followerTotal}
                busyId={followerBusyId}
                onFollowBack={handleFollowBack}
                nav={nav}
              />

              {/* ── Seller: Supplier Intelligence ── */}
              <div className="pf-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <SupplierProfileSection
                  profile={sellerProf}
                  onSaved={() => loadProfile({ keepCurrent: true })}
                />
              </div>

              {/* ── Seller: Trust Score + Verification ── */}
              <div className="pf-card pf-standing-card">
                <h3 className="pf-section-title">Seller Standing</h3>
                <div className="pf-trust-row">
                  <Award size={18} color={trustColor} strokeWidth={1.8} />
                  <span className="pf-trust-label">Trust Score</span>
                  <span className="pf-trust-value">{trustScore == null ? '—' : trustScore.toFixed(0)}</span>
                  <div className="pf-trust-bar-wrap">
                    <div className="pf-trust-bar-fill" style={{ width: `${trustScore ?? 0}%`, background: trustColor }} />
                  </div>
                </div>
                {trustError && <p className="pf-supplier-error">Trust score is unavailable right now.</p>}
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <ShieldCheck size={16} color={sellerProf?.verification_status === 'verified' ? '#16A34A' : '#D97706'} strokeWidth={1.8} />
                  <span style={{ fontSize: 13, color: 'var(--gray-600)', fontWeight: 600 }}>Verification</span>
                  <span className={`pf-verification-badge pf-verification-badge--${sellerProf?.verification_status ?? 'pending'}`}>
                    {(sellerProf?.verification_status ?? 'pending').charAt(0).toUpperCase() + (sellerProf?.verification_status ?? 'pending').slice(1)}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <div className="pf-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <h3 className="pf-section-title">Account</h3>
              <p style={{ fontSize: 13.5, color: 'var(--gray-600)' }}>
                This account is not linked to a buyer or seller profile. You can still update your name.
              </p>
              {saveError && <p className="pf-supplier-error">{saveError}</p>}
              {saveNote && <p className="pf-save-note">{saveNote}</p>}
              <button className="pf-save-btn" onClick={handleSave} disabled={saving}>
                <Save size={15} /> {saving ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
