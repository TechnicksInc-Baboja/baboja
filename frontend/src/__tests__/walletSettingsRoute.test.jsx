import { describe, expect, it } from 'vitest'
import { matchRoutes } from 'react-router-dom'
import { router } from '../router'
import { AdminFees, AdminWalletSettings } from '../pages/lazyPages'

function routeElementAt(path) {
  const matches = matchRoutes(router.routes, path)
  return matches?.[matches.length - 1]?.route.element.type
}

describe('admin wallet settings routes', () => {
  it('routes Wallet Settings to its dedicated page and keeps Fees separate', () => {
    expect(routeElementAt('/admin/wallet-settings')).toBe(AdminWalletSettings)
    expect(routeElementAt('/admin/fees')).toBe(AdminFees)
  })
})
