import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const settings = vi.hoisted(() => vi.fn())
const settingsUpdate = vi.hoisted(() => vi.fn())

vi.mock('../services/adminService', () => ({
  adminService: { settings, settingsUpdate },
}))

import AdminSettings from '../pages/AdminSettings'

beforeEach(() => {
  settings.mockReset()
  settings.mockResolvedValue([
    {
      key: 'calling_enabled',
      value: true,
      value_type: 'boolean',
      label: 'In-App Voice and Video Calls',
    },
    {
      key: 'platform_name',
      value: 'bAboja',
      value_type: 'string',
      label: 'Platform Name',
    },
    {
      key: 'wallet_contact_fee',
      value: '500.00',
      value_type: 'decimal',
      label: 'Seller Contact Fee',
    },
  ])
  settingsUpdate.mockReset()
  settingsUpdate.mockResolvedValue({ updated: ['calling_enabled'] })
})

describe('AdminSettings calling control', () => {
  it('saves calling_enabled as a boolean without including fee settings', async () => {
    render(<AdminSettings />)

    const callingToggle = await screen.findByRole('checkbox', {
      name: 'In-App Voice and Video Calls',
    })
    fireEvent.click(callingToggle)
    fireEvent.click(screen.getByRole('button', { name: 'Save Settings' }))

    await waitFor(() => {
      expect(settingsUpdate).toHaveBeenCalledWith({
        settings: {
          calling_enabled: false,
          platform_name: 'bAboja',
        },
      })
    })
  })
})
