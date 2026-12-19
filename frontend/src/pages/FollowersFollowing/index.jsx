import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, RefreshCw, ShieldCheck, UserPlus, UserCheck, Users } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { followService } from '../../services'

const PAGE_LIMIT = 100

const COPY = {
  buyer: {
    intro: 'Sellers who follow you, and the sellers you follow back.',
    followersTitle: 'Sellers following you',
    followersEmpty: 'No sellers follow you yet. Sellers can follow buyers they have completed an order with.',
    followingTitle: 'Sellers you follow',
    followingEmpty: 'You are not following any sellers yet.',
    profilePath: (person) => `/sellers/${person.id}/profile`,
  },
  seller: {
    intro: 'Buyers who follow you, and the buyers you follow.',
    followersTitle: 'Buyers following you',
    followersEmpty: 'No buyers follow you yet.',
    followingTitle: 'Buyers you follow',
    followingEmpty: 'You are not following any buyers yet. Sellers can follow buyers after a completed order.',
    profilePath: (person) => `/buyers/${person.id}/profile`,
  },
}

function PeopleList({ title, people, empty, profilePath, nav, busyId, onToggle }) {
  return (
    <div className="pf-card">
      <h3 className="pf-section-title">{title} ({people.length})</h3>
      {people.length === 0 ? (
        <p style={{ color: 'var(--gray-500)', fontSize: 13, margin: 0 }}>{empty}</p>
      ) : (
        <div className="sp-followers-list">
          {people.map((person) => {
            const following = Boolean(person.is_following)
            return (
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
                {onToggle && (
                  <button
                    type="button"
                    className={`sp-follow-back-btn${following ? ' sp-follow-back-btn--active' : ''}`}
                    onClick={() => onToggle(person)}
                    disabled={busyId === person.id}
                    aria-pressed={following}
                  >
                    {following ? <UserCheck size={14} /> : <UserPlus size={14} />}
                    {following ? 'Following' : 'Follow back'}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default function FollowersFollowingPage() {
  const nav = useNavigate()
  const { isBuyer, isSeller } = useApp()
  const role = isBuyer ? 'buyer' : isSeller ? 'seller' : null
  const copy = role ? COPY[role] : null

  const [tab, setTab] = useState('followers')
  const [followers, setFollowers] = useState([])
  const [following, setFollowing] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!role) {
      setLoading(false)
      return undefined
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    Promise.all([
      followService.followers({ page_size: PAGE_LIMIT }),
      followService.following({ page_size: PAGE_LIMIT }),
    ])
      .then(([followersRes, followingRes]) => {
        if (cancelled) return
        setFollowers(Array.isArray(followersRes) ? followersRes : (followersRes?.results ?? []))
        setFollowing(Array.isArray(followingRes) ? followingRes : (followingRes?.results ?? []))
      })
      .catch((err) => {
        if (cancelled) return
        setError(err?.message || 'Could not load your followers right now.')
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [role, reloadKey])

  const handleToggle = async (person) => {
    if (busyId) return
    setNotice(null)
    setBusyId(person.id)
    try {
      const res = await followService.toggle(person.id)
      const nowFollowing = Boolean(res?.following)
      setFollowers((rows) => rows.map((row) => (
        row.id === person.id ? { ...row, is_following: nowFollowing } : row
      )))
      setFollowing((rows) => {
        const without = rows.filter((row) => row.id !== person.id)
        return nowFollowing ? [{ ...person, is_following: true }, ...without] : without
      })
    } catch (err) {
      setNotice(err?.message || 'Could not update follow. Please try again.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="sp-page">
      <button className="sp-back" onClick={() => nav('/profile')}>
        <ArrowLeft size={16} /> Back to profile
      </button>

      <div className="sp-header">
        <div className="sp-header-info">
          <h1 className="sp-name">
            <Users size={22} /> Followers &amp; Following
          </h1>
          {copy && <p className="sp-description">{copy.intro}</p>}
        </div>
      </div>

      {notice && <div className="br-notice" role="alert">{notice}</div>}

      {loading ? (
        <div className="sp-loading"><div className="br-spinner" /><span>Loading followers…</span></div>
      ) : error ? (
        <div className="br-error" style={{ padding: 40 }}>
          <p>{error}</p>
          <button className="br-retry-btn" onClick={() => setReloadKey((value) => value + 1)}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      ) : !copy ? (
        <div className="pf-card">
          <p style={{ color: 'var(--gray-500)', fontSize: 13, margin: 0 }}>
            Followers are available for buyer and seller accounts.
          </p>
        </div>
      ) : (
        <>
          <div className="ff-tabs" role="tablist" aria-label="Followers and following">
            {[
              { key: 'followers', label: copy.followersTitle, count: followers.length },
              { key: 'following', label: copy.followingTitle, count: following.length },
            ].map(({ key, label, count }) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={`ff-tab${tab === key ? ' ff-tab--active' : ''}`}
                onClick={() => setTab(key)}
              >
                {label}
                <span className="ff-tab-count">({count})</span>
              </button>
            ))}
          </div>
          {tab === 'followers' ? (
            <PeopleList
              title={copy.followersTitle}
              people={followers}
              empty={copy.followersEmpty}
              profilePath={copy.profilePath}
              nav={nav}
              busyId={busyId}
              onToggle={role === 'buyer' ? handleToggle : undefined}
            />
          ) : (
            <PeopleList
              title={copy.followingTitle}
              people={following}
              empty={copy.followingEmpty}
              profilePath={copy.profilePath}
              nav={nav}
              busyId={busyId}
              onToggle={handleToggle}
            />
          )}
        </>
      )}
    </div>
  )
}
