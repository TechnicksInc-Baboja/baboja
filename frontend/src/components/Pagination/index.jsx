import { ChevronLeft, ChevronRight } from 'lucide-react'

export default function Pagination({ currentPage, totalPages, onPageChange, totalCount, pageSize, loading }) {
  if (totalPages <= 0) return null

  return (
    <div className="pg-bar">
      <button
        className="pg-btn"
        disabled={currentPage <= 1 || loading}
        onClick={() => onPageChange(currentPage - 1)}
      >
        <ChevronLeft size={15} />
        <span className="pg-btn-label">Previous</span>
      </button>

      <div className="pg-info">
        <span className="pg-page-indicator">Page {currentPage} of {totalPages}</span>
        {totalCount != null && (
          <span className="pg-count">
            Showing {Math.min((currentPage - 1) * (pageSize || 20) + 1, totalCount)}
            –{Math.min(currentPage * (pageSize || 20), totalCount)} of {totalCount.toLocaleString()}
          </span>
        )}
      </div>

      <button
        className="pg-btn"
        disabled={currentPage >= totalPages || loading}
        onClick={() => onPageChange(currentPage + 1)}
      >
        <span className="pg-btn-label">Next</span>
        <ChevronRight size={15} />
      </button>
    </div>
  )
}
