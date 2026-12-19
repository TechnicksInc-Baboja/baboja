import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { Shield, TrendingUp, TrendingDown, AlertTriangle, RefreshCw } from 'lucide-react'
import { adminMatchingService } from '../../../services/adminMatchingService'

interface SellerTrustItem {
  seller_id: number
  seller_name?: string
  trust_score: number
}

export default function SellerTrustAnalytics() {
  const [sellers, setSellers] = useState<SellerTrustItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchData = async () => {
    setLoading(true)
    setError(null)
    try {
      // The statuses endpoint is paginated: one page (page_size=100) silently
      // analysed only the first slice of sellers, yet the header claimed the
      // whole set. Walk the pages so every seller is counted.
      const items: any[] = []
      for (let page = 1; page <= 20; page += 1) {
        const statuses: any = await adminMatchingService.getSellerStatuses({ page_size: 100, page })
        const batch: any[] = statuses?.results ?? (Array.isArray(statuses) ? statuses : [])
        items.push(...batch)
        if (!statuses?.next || batch.length === 0) break
      }
      const trustPromises = items.map(async (s: any) => {
        try {
          const t: any = await adminMatchingService.getSellerTrust(s.seller_id)
          return { seller_id: s.seller_id, seller_name: s.seller_name, trust_score: parseFloat(t?.trust_score ?? 0) }
        } catch {
          return { seller_id: s.seller_id, seller_name: s.seller_name, trust_score: 0 }
        }
      })
      const results = await Promise.allSettled(trustPromises)
      const trustSellers = results
        .filter((r) => r.status === 'fulfilled')
        .map((r) => (r as PromiseFulfilledResult<SellerTrustItem>).value)
        .sort((a, b) => b.trust_score - a.trust_score)
      setSellers(trustSellers)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load trust data')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchData() }, [])

  const avgScore = sellers.length > 0
    ? (sellers.reduce((sum, s) => sum + s.trust_score, 0) / sellers.length).toFixed(2)
    : '0.00'

  const topSellers = sellers.slice(0, 5)
  const bottomSellers = sellers.slice(-5).reverse()

  const bins = [
    { label: '0-2', count: sellers.filter((s) => s.trust_score < 2).length, color: '#DC2626' },
    { label: '2-4', count: sellers.filter((s) => s.trust_score >= 2 && s.trust_score < 4).length, color: '#F59E0B' },
    { label: '4-6', count: sellers.filter((s) => s.trust_score >= 4 && s.trust_score < 6).length, color: '#6366f1' },
    { label: '6-8', count: sellers.filter((s) => s.trust_score >= 6 && s.trust_score < 8).length, color: '#10b981' },
    { label: '8-10', count: sellers.filter((s) => s.trust_score >= 8).length, color: '#16A34A' },
  ]

  const maxBinCount = Math.max(...bins.map((b) => b.count), 1)

  return (
    <div className="ad-chart-card ad-chart-full">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
        <div className="ad-chart-title" style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
          <Shield size={16} color="#10b981" />
          Seller Trust Analytics
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <span style={{ fontSize: 12, color: '#6B7280' }}>
            Avg: <strong>{avgScore}</strong>
            &middot; <strong>{sellers.length}</strong> sellers
          </span>
          <button
            className="ad-retry-btn"
            onClick={fetchData}
            disabled={loading}
            style={{ padding: '4px 10px', fontSize: 12 }}
          >
            <RefreshCw size={12} className={loading ? 'ad-shimmer' : ''} />
          </button>
        </div>
      </div>

      {error && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 0 12px', color: '#DC2626', fontSize: 13 }}>
          <AlertTriangle size={14} />
          <span>{error}</span>
        </div>
      )}

      {loading && sellers.length === 0 && (
        <div style={{ padding: 24, textAlign: 'center', color: '#9CA3AF', fontSize: 13 }}>Loading trust data…</div>
      )}

      {!loading && sellers.length === 0 && (
        <div style={{ padding: 24, textAlign: 'center', color: '#9CA3AF', fontSize: 13 }}>
          No seller trust data available
        </div>
      )}

      {sellers.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
          <div>
            <h4 style={{ fontSize: 12, fontWeight: 600, color: '#6B7280', textTransform: 'uppercase', marginBottom: 12 }}>
              Score Distribution
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {bins.map((bin) => (
                <div key={bin.label} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12, color: '#6B7280', width: 32, flexShrink: 0 }}>{bin.label}</span>
                  <div style={{ flex: 1, height: 20, background: '#F3F4F6', borderRadius: 4, overflow: 'hidden' }}>
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${(bin.count / maxBinCount) * 100}%` }}
                      transition={{ duration: 0.6, ease: 'easeOut' }}
                      style={{
                        height: '100%',
                        background: bin.color,
                        borderRadius: 4,
                        minWidth: bin.count > 0 ? 4 : 0,
                      }}
                    />
                  </div>
                  <span style={{ fontSize: 12, color: '#111827', fontWeight: 600, width: 24, textAlign: 'right' }}>{bin.count}</span>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <h4 style={{ fontSize: 12, fontWeight: 600, color: '#6B7280', textTransform: 'uppercase', marginBottom: 8 }}>
                  <TrendingUp size={12} style={{ display: 'inline', marginRight: 4 }} />
                  Top Sellers
                </h4>
                {topSellers.map((s) => (
                  <div key={s.seller_id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 0', fontSize: 12, borderBottom: '1px solid #F3F4F6' }}>
                    <span style={{ color: '#374151' }}>{s.seller_name ?? `Seller #${s.seller_id}`}</span>
                    <span style={{ fontWeight: 600, color: '#10b981' }}>{s.trust_score.toFixed(1)}</span>
                  </div>
                ))}
              </div>
              <div>
                <h4 style={{ fontSize: 12, fontWeight: 600, color: '#6B7280', textTransform: 'uppercase', marginBottom: 8 }}>
                  <TrendingDown size={12} style={{ display: 'inline', marginRight: 4 }} />
                  Bottom Sellers
                </h4>
                {bottomSellers.map((s) => (
                  <div key={s.seller_id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 0', fontSize: 12, borderBottom: '1px solid #F3F4F6' }}>
                    <span style={{ color: '#374151' }}>{s.seller_name ?? `Seller #${s.seller_id}`}</span>
                    <span style={{ fontWeight: 600, color: '#DC2626' }}>{s.trust_score.toFixed(1)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
