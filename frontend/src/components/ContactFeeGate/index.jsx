import { X } from 'lucide-react'

function ModalShell({ title, children, onClose, disabled }) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="confirm-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="report-modal-header">
          <h3>{title}</h3>
          <button
            type="button"
            className="report-modal-close"
            onClick={onClose}
            disabled={disabled}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

/**
 * Renders the contact-fee flow for a gate returned by `useContactFeeGate`.
 * Reuses the app's global modal styles so it matches the other fee prompts.
 */
export default function ContactFeeModal({ gate }) {
  if (!gate?.modal) return null

  const { modal, access, paying, errorMessage, closeModal, confirmPay, goToWallet } = gate
  const fee = access?.fee
  const days = access?.duration_days
  const isCallAccess = access?.scope === 'call'
  const isBuyer = gate?.audience === 'buyer'
  const counterparty = isBuyer ? 'sellers' : 'buyers'
  const unlockTitle = isCallAccess
    ? 'Call Access Required'
    : isBuyer ? 'Unlock Seller Contact' : 'Unlock Contact Access'

  if (modal === 'confirm') {
    if (fee == null || days == null) {
      return (
        <ModalShell title="Fee Details Unavailable" onClose={closeModal}>
          <p className="confirm-modal-text">Current contact-access pricing could not be loaded. Close this message and try again.</p>
        </ModalShell>
      )
    }
    return (
      <ModalShell title={unlockTitle} onClose={closeModal} disabled={paying}>
        <p className="confirm-modal-text" style={{ marginTop: 8 }}>
          {isCallAccess ? (
            <>
              <strong>Call access is required.</strong> Pay your own{' '}
              <strong>₦{fee}</strong> platform contact fee for <strong>{days} days</strong>{' '}
              to place calls and answer incoming calls. Incoming calls will keep ringing
              while the caller remains on the call; you can answer once payment is complete.
            </>
          ) : (
            <>
              <strong>Contact access expired.</strong> Your three-day access has expired. Renew the existing{' '}
              <strong>₦{fee}</strong> contact fee for <strong>{days} days (72 hours)</strong>{' '}
              to continue communicating with {counterparty}. If the other participant already
              has valid contact access, you will not be charged again.
            </>
          )}
        </p>
        <div className="report-modal-actions">
          <button className="auth-btn" onClick={confirmPay} disabled={paying}>
            {paying ? 'Processing…' : `Pay ₦${fee}`}
          </button>
          <button className="br-cancel-btn" onClick={closeModal} disabled={paying}>
            Cancel
          </button>
        </div>
      </ModalShell>
    )
  }

  if (modal === 'fund') {
    return (
      <ModalShell title="Wallet Balance Too Low" onClose={closeModal}>
        <p className="confirm-modal-text">
          You need at least <strong>₦{fee}</strong> in your wallet to unlock {counterparty === 'sellers' ? 'seller' : 'buyer'} contact.
          Please fund your wallet and try again.
        </p>
        <div className="report-modal-actions">
          <button className="auth-btn" onClick={goToWallet}>Fund Wallet</button>
          <button className="br-cancel-btn" onClick={closeModal}>Cancel</button>
        </div>
      </ModalShell>
    )
  }

  if (modal === 'noWallet') {
    return (
      <ModalShell title="No Wallet Connected" onClose={closeModal}>
        <p className="confirm-modal-text">
          You need to set up a wallet to unlock {counterparty === 'sellers' ? 'seller' : 'buyer'} contact. Please create your
          wallet first and try again.
        </p>
        <div className="report-modal-actions">
          <button className="auth-btn" onClick={goToWallet}>Create Wallet</button>
          <button className="br-cancel-btn" onClick={closeModal}>Cancel</button>
        </div>
      </ModalShell>
    )
  }

  return (
    <ModalShell
      title={modal === 'actionError' ? 'Contact access activated' : 'Payment Failed'}
      onClose={closeModal}
    >
      <p className="confirm-modal-text">{errorMessage}</p>
      <div className="report-modal-actions">
        <button className="auth-btn" onClick={closeModal}>OK</button>
      </div>
    </ModalShell>
  )
}
