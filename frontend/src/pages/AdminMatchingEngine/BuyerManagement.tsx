import { useState } from 'react'

interface BuyerStatus {
  id: number
  buyer: number
  buyer_email: string
  buyer_name: string
  suspended: boolean
  banned: boolean
  under_investigation: boolean
  whitelisted: boolean
  manual_trust_score: string | null
}

interface Props {
  buyerStatuses: BuyerStatus[]
  onAction: (buyerId: number, action: string) => void
}

export default function BuyerManagement({ buyerStatuses, onAction }: Props) {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const perPage = 10

  const filtered = buyerStatuses.filter(s =>
    String(s.buyer).includes(search) ||
    s.buyer_email?.toLowerCase().includes(search.toLowerCase()) ||
    s.buyer_name?.toLowerCase().includes(search.toLowerCase())
  )

  const pages = Math.ceil(filtered.length / perPage)
  const pageItems = filtered.slice(page * perPage, (page + 1) * perPage)

  return (
    <div>
      <div className="ame-search">
        <input
          type="text"
          placeholder="Search by buyer ID, email, or name…"
          value={search}
          onChange={e => { setSearch(e.target.value); setPage(0) }}
          className="ame-input"
        />
      </div>

      {pageItems.length === 0 ? (
        <div className="ame-empty">No buyer statuses match the current filters.</div>
      ) : (
        <div className="ame-table-wrap">
          <table className="ame-table">
            <thead>
              <tr>
                <th>Buyer ID</th>
                <th>Name</th>
                <th>Email</th>
                <th>Suspended</th>
                <th>Banned</th>
                <th>Investigation</th>
                <th>Whitelisted</th>
                <th>Trust Score</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {pageItems.map(s => (
                <tr key={s.id}>
                  <td><strong>#{s.buyer}</strong></td>
                  <td style={{ color: '#f1f5f9' }}>{s.buyer_name}</td>
                  <td style={{ color: '#94a3b8', fontSize: 13 }}>{s.buyer_email}</td>
                  <td>
                    <span className={`ame-badge ${s.suspended ? 'ame-badge-danger' : 'ame-badge-inactive'}`}>
                      {s.suspended ? 'Yes' : 'No'}
                    </span>
                  </td>
                  <td>
                    <span className={`ame-badge ${s.banned ? 'ame-badge-danger' : 'ame-badge-inactive'}`}>
                      {s.banned ? 'Yes' : 'No'}
                    </span>
                  </td>
                  <td>
                    <span className={`ame-badge ${s.under_investigation ? 'ame-badge-warning' : 'ame-badge-inactive'}`}>
                      {s.under_investigation ? 'Yes' : 'No'}
                    </span>
                  </td>
                  <td>
                    <span className={`ame-badge ${s.whitelisted ? 'ame-badge-success' : 'ame-badge-inactive'}`}>
                      {s.whitelisted ? 'Yes' : 'No'}
                    </span>
                  </td>
                  <td>
                    <span style={{ color: '#94a3b8' }}>{s.manual_trust_score ?? '—'}</span>
                  </td>
                  <td>
                    <div className="ame-actions">
                      <button
                        className={`ame-btn ame-btn-sm ${s.suspended ? 'ame-btn-primary' : 'ame-btn-outline'}`}
                        onClick={() => onAction(s.buyer, 'suspend')}
                      >
                        {s.suspended ? 'Unsuspend' : 'Suspend'}
                      </button>
                      <button
                        className={`ame-btn ame-btn-sm ${s.banned ? 'ame-btn-primary' : 'ame-btn-danger'}`}
                        onClick={() => onAction(s.buyer, 'ban')}
                      >
                        {s.banned ? 'Unban' : 'Ban'}
                      </button>
                      <button
                        className={`ame-btn ame-btn-sm ${s.whitelisted ? 'ame-btn-danger' : 'ame-btn-warning'}`}
                        onClick={() => onAction(s.buyer, 'whitelist')}
                      >
                        {s.whitelisted ? 'Unwhitelist' : 'Whitelist'}
                      </button>
                      <button
                        className={`ame-btn ame-btn-sm ${s.under_investigation ? 'ame-btn-primary' : 'ame-btn-outline'}`}
                        onClick={() => onAction(s.buyer, 'investigate')}
                      >
                        {s.under_investigation ? 'Clear' : 'Investigate'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <div className="ame-pagination">
          {Array.from({ length: pages }, (_, i) => (
            <button
              key={i}
              className={`ame-page-btn ${i === page ? 'ame-page-btn--active' : ''}`}
              onClick={() => setPage(i)}
            >
              {i + 1}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
