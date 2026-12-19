import { useState } from 'react'
import { X, Download } from 'lucide-react'
import { adminService } from '../../services/adminService'

const METRICS = [
  { key: 'demands', label: 'Demand Growth' },
  { key: 'offers', label: 'Offer Activity' },
  { key: 'escrows', label: 'Escrow Volume' },
  { key: 'wallets', label: 'Wallet Transactions' },
  { key: 'users', label: 'User Acquisition' },
  { key: 'revenue', label: 'Revenue' },
  { key: 'conversion', label: 'Conversion Funnel' },
]

const FORMATS = [
  { key: 'csv', label: 'CSV' },
  { key: 'json', label: 'JSON' },
]

interface ExportModalProps {
  period: string
  dateFrom: string
  dateTo: string
  onClose: () => void
}

export default function ExportModal({ period, dateFrom, dateTo, onClose }: ExportModalProps) {
  const [selectedMetric, setSelectedMetric] = useState('demands')
  const [selectedFormat, setSelectedFormat] = useState('csv')
  const [exporting, setExporting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const handleExport = async () => {
    setExporting(true)
    setErrorMsg('')
    try {
      const params = { metric: selectedMetric, period, from: dateFrom, to: dateTo }
      const res = await adminService.analyticsExport(params, selectedFormat)

      let blob: Blob
      let ext: string
      if (selectedFormat === 'csv') {
        blob = new Blob([res as any], { type: 'text/csv' })
        ext = 'csv'
      } else {
        blob = new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' })
        ext = 'json'
      }

      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const date = new Date().toISOString().slice(0, 10)
      a.download = `${selectedMetric}_${period}_${date}.${ext}`
      a.click()
      URL.revokeObjectURL(url)
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="aa-modal-overlay" onClick={onClose}>
      <div className="aa-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 480 }}>
        <div className="aa-modal-header">
          <h2>Export Analytics</h2>
          <button className="aa-modal-close" onClick={onClose}><X size={16} /></button>
        </div>

        <div style={{ marginBottom: 16 }}>
          <label className="aa-export-label">Metric</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {METRICS.map(m => (
              <button
                key={m.key}
                onClick={() => setSelectedMetric(m.key)}
                className={`aa-export-metric-btn${selectedMetric === m.key ? ' aa-export-metric-btn--active' : ''}`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ marginBottom: 20 }}>
          <label className="aa-export-label">Format</label>
          <div style={{ display: 'flex', gap: 6 }}>
            {FORMATS.map(f => (
              <button
                key={f.key}
                onClick={() => setSelectedFormat(f.key)}
                className={`aa-export-metric-btn${selectedFormat === f.key ? ' aa-export-metric-btn--active' : ''}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {errorMsg && (
          <p style={{ fontSize: 13, color: '#ef4444', marginBottom: 12 }}>{errorMsg}</p>
        )}

        <div className="aa-export-footer">
          <button className="aa-export-cancel-btn" onClick={onClose} disabled={exporting}>
            Cancel
          </button>
          <button className="aa-export-dl-btn" onClick={handleExport} disabled={exporting}>
            <Download size={14} />
            {exporting ? 'Exporting\u2026' : 'Download'}
          </button>
        </div>
      </div>
    </div>
  )
}
