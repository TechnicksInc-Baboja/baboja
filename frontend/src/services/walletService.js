import { get, post } from './api'

export const walletService = {
  getWallet:          ()               => get('/wallet/'),
  transactions:      (params)          => get('/transactions/', params),
  initializeDeposit: (payload)         => post('/wallet/deposit/', payload),
  verifyDeposit:     (payload)         => post('/wallet/verify/', payload),
  withdraw:          (payload)         => post('/wallet/withdraw/', payload),

  getContactAccess:  (params)          => get('/seller/contact-access/', params),
  payContactFee:     (payload = {})    => post('/seller/pay-contact-fee/', payload),

  getBuyerContactAccess: (params)      => get('/buyer/contact-access/', params),
  payBuyerContactFee:    (payload = {}) => post('/buyer/pay-contact-fee/', payload),
}
