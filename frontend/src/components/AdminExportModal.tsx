import { useState } from 'react'
import { X, Download } from 'lucide-react'

interface AdminExportModalProps {
  title: string
  filename: string
  exportMethod: (params: { fmt: string }) => Promise<any>
  filterSummary?: string
  onClose: () => void
}

const FORMATS = [
  { key: 'csv', label: 'CSV' },
  { key: 'json', label: 'JSON' },
]

export default function AdminExportModal({
  title, filename, exportMethod, filterSummary, onClose,
}: AdminExportModalProps) {
  const [selectedFormat, setSelectedFormat] = useState<'csv' | 'json'>('csv')
  const [exporting, setExporting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const handleExport = async () => {
    setExporting(true)
    setErrorMsg('')
    try {
      const res = await exportMethod({ fmt: selectedFormat })
      const ext = selectedFormat
      const blob = selectedFormat === 'csv'
        ? new Blob([res as string], { type: 'text/csv' })
        : new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const date = new Date().toISOString().slice(0, 10)
      a.download = `${filename}_${date}.${ext}`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      onClose()
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="aa-modal-overlay" onClick={onClose}>
      <div className="aa-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 420 }}>
        <div className="aa-modal-header">
          <h2>{title}</h2>
          <button className="aa-modal-close" onClick={onClose}><X size={16} /></button>
        </div>

        <div style={{ marginBottom: 16 }}>
          <label className="aa-export-label">Format</label>
          <div style={{ display: 'flex', gap: 6 }}>
            {FORMATS.map(f => (
              <button
                key={f.key}
                onClick={() => setSelectedFormat(f.key as 'csv' | 'json')}
                className={`aa-export-metric-btn${selectedFormat === f.key ? ' aa-export-metric-btn--active' : ''}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {filterSummary && (
          <p style={{ fontSize: 12, color: '#94a3b8', marginBottom: 12 }}>
            {filterSummary}
          </p>
        )}

        {errorMsg && (
          <p style={{ fontSize: 13, color: '#ef4444', marginBottom: 12 }}>
            {errorMsg}
          </p>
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
