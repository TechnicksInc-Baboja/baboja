import { useState } from 'react'
import { adminService } from '../../services/adminService'

interface Filters {
  search: string
  action_group: string
  action: string
  status: string
  date_from: string
  date_to: string
}

interface Props {
  filters: Filters
  onClose: () => void
}

export default function AuditLogExport({ filters, onClose }: Props) {
  const [format, setFormat] = useState<'csv' | 'json'>('csv')
  const [exporting, setExporting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const handleExport = async () => {
    setExporting(true)
    setErrorMsg('')
    try {
      const params: any = {}
      if (filters.date_from) params.date_from = filters.date_from
      if (filters.date_to) params.date_to = filters.date_to
      if (filters.action_group) params.action_group = filters.action_group
      if (filters.action) params.action = filters.action
      if (filters.status) params.status = filters.status
      if (filters.search) params.search = filters.search

      const data = await adminService.auditLogExport(params, format)
      const blob = format === 'csv'
        ? new Blob([data as string], { type: 'text/csv' })
        : new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `audit-log-${new Date().toISOString().slice(0, 10)}.${format}`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      onClose()
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Export failed')
    }
    finally { setExporting(false) }
  }

  return (
    <div className="aa-modal-overlay" onClick={onClose}>
      <div className="aa-modal" onClick={(e) => e.stopPropagation()}>
        <h2>Export Audit Log</h2>
        <p>Download audit log entries as CSV or JSON. Exports respect your current date range and group filters.</p>

        <label className="as-modal-label" style={{ display: 'block', marginBottom: 8 }}>Format</label>
        <div style={{ display: 'flex', gap: 12, marginBottom: 20 }}>
          <label className="as-perm-check" style={{ cursor: 'pointer' }}>
            <input type="radio" name="format" value="csv" checked={format === 'csv'} onChange={() => setFormat('csv')} />
            <label>CSV</label>
          </label>
          <label className="as-perm-check" style={{ cursor: 'pointer' }}>
            <input type="radio" name="format" value="json" checked={format === 'json'} onChange={() => setFormat('json')} />
            <label>JSON</label>
          </label>
        </div>

        {(filters.date_from || filters.date_to) && (
          <p style={{ fontSize: 12, color: '#94a3b8', marginBottom: 12 }}>
            Export range: {filters.date_from || 'any'} – {filters.date_to || 'any'}
            {filters.action_group && ` · Group: ${filters.action_group}`}
          </p>
        )}

        {errorMsg && (
          <p style={{ fontSize: 13, color: '#ef4444', marginBottom: 12 }}>{errorMsg}</p>
        )}

        <div className="aa-modal-actions">
          <button className="aa-modal-btn aa-modal-btn-cancel" onClick={onClose} disabled={exporting}>Cancel</button>
          <button className={`aa-modal-btn ${format === 'csv' ? 'aa-modal-btn-success' : 'aa-modal-btn-primary'}`} onClick={handleExport} disabled={exporting}>
            {exporting ? 'Exporting...' : `Download ${format.toUpperCase()}`}
          </button>
        </div>
      </div>
    </div>
  )
}
