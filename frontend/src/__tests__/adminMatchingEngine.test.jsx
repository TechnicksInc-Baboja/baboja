// Phase 12 · Area 6 — Admin matching-engine configuration
//
// Target: src/pages/AdminMatchingEngine (index.tsx + ScoringControls.tsx)
// driven by src/services/adminMatchingService.
// Config loads from adminMatchingService.getConfig; editing a scoring
// weight and saving must call adminMatchingService.updateConfig with the
// edited value (after the reason-modal confirmation).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Proxy-backed mock: any method the control centre calls resolves to {}.
const svc = vi.hoisted(() => {
  const fns = {}
  return new Proxy(fns, {
    get(target, prop) {
      if (!(prop in target)) target[prop] = vi.fn().mockResolvedValue({})
      return target[prop]
    },
  })
})

vi.mock('../services/adminMatchingService', () => ({
  adminMatchingService: svc,
}))

import AdminMatchingEngine from '../pages/AdminMatchingEngine'

const CONFIG = {
  similarity_weight: '0.2',
  weight_category_fit: '0.3',
  weight_workload: '0.2',
  weight_trust: '0.2',
  weight_location: '0.1',
  weight_budget: '0',
  weight_response: '0',
  weight_completion: '0',
  weight_availability: '0',
  weight_feedback: '0',
  weight_delivery: '0',
  weight_subscription: '0',
  max_waves_per_demand: 3,
  wave_interval_minutes: 60,
  sellers_per_wave: 20,
}

async function renderLoadedEngine() {
  const view = render(<AdminMatchingEngine />)
  await screen.findByText('Scoring Weights')
  await screen.findByText('100% of 100%')
  return view
}

describe('AdminMatchingEngine (Area 6 — admin configuration)', () => {
  beforeEach(() => {
    for (const key of Object.keys(svc)) {
      svc[key].mockReset()
      svc[key].mockResolvedValue({})
    }
    svc.getConfig.mockResolvedValue({ ...CONFIG, id: 5, updated_at: 'now', matching_paused: false })
    svc.getGlobalStatus.mockResolvedValue({
      matching_enabled: true, matching_paused: false, active_demands: 4, sellers_scored_today: 12,
    })
    svc.getSellerStatuses.mockResolvedValue([])
    svc.getBuyerStatuses.mockResolvedValue([])
    svc.getMonitor.mockResolvedValue({
      global: {
        matching_enabled: true, matching_paused: false,
        capacity_evaluation_enabled: false, geographic_evaluation_enabled: false,
        reputation_ranking_enabled: false,
      },
      active_demands: [],
      failed_jobs: [],
      notification_failures: { wave_dispatch_failures_24h: 0, push_failures_24h: 0 },
    })
    svc.getSellerInspection.mockResolvedValue([])
    svc.getAdminActionLogs.mockResolvedValue({ results: [] })
    svc.getAIConfig.mockResolvedValue({})
    svc.getAIErrors.mockResolvedValue([])
    svc.updateConfig.mockResolvedValue({ ...CONFIG })
  })

  it('loads config from adminMatchingService.getConfig and shows the weights UI', async () => {
    render(<AdminMatchingEngine />)

    expect(await screen.findByText('Matching Control Centre')).toBeInTheDocument()
    expect(await screen.findByText('Scoring Weights')).toBeInTheDocument()
    expect(svc.getConfig).toHaveBeenCalledTimes(1)

    // Total badge: 0.2 + 0.3 + 0.2 + 0.2 + 0.1 = 1.0 → 100%.
    expect(await screen.findByText('100% of 100%')).toBeInTheDocument()

    // Sliders reflect the loaded config (similarity is the first slider).
    const sliders = screen.getAllByRole('slider')
    expect(sliders.length).toBeGreaterThanOrEqual(12)
    expect(sliders[0].value).toBe('20') // similarity_weight 0.2 → 20
  })

  it('sends the edited weight to adminMatchingService.updateConfig after reason confirmation', async () => {
    await renderLoadedEngine()

    const sliders = screen.getAllByRole('slider')
    fireEvent.change(sliders[0], { target: { value: '40' } })
    expect(sliders[0].value).toBe('40')

    // Save → reason modal → confirm inside the modal scope.
    await userEvent.click(screen.getByRole('button', { name: 'Save Configuration' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Save Matching Configuration')).toBeInTheDocument()

    await userEvent.type(within(dialog).getByPlaceholderText(/Reason/), 'phase 12 tuning')
    await userEvent.click(within(dialog).getByRole('button', { name: /save configuration/i }))

    await waitFor(() => expect(svc.updateConfig).toHaveBeenCalledTimes(1))
    const payload = svc.updateConfig.mock.calls[0][0]
    expect(payload).toEqual(expect.objectContaining({
      similarity_weight: '0.4',
      reason: 'phase 12 tuning',
    }))
    // Derived/readonly fields are stripped from the save payload.
    expect(payload.id).toBeUndefined()
    expect(payload.updated_at).toBeUndefined()
    expect(payload.matching_paused).toBeUndefined()

    // Success banner appears after the save round-trips.
    expect(await screen.findByText('Configuration saved successfully')).toBeInTheDocument()
  })

  it('shows the failure banner when updateConfig rejects', async () => {
    svc.updateConfig.mockRejectedValue(new Error('Weights must total 100%'))
    await renderLoadedEngine()

    fireEvent.change(screen.getAllByRole('slider')[0], { target: { value: '60' } })

    await userEvent.click(screen.getByRole('button', { name: 'Save Configuration' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByPlaceholderText(/Reason/), 'bad weights')
    await userEvent.click(within(dialog).getByRole('button', { name: /save configuration/i }))

    expect(await screen.findByText('Weights must total 100%')).toBeInTheDocument()
  })

  it('disables the save button with "Saving…" while the save is in-flight', async () => {
    let resolveSave
    svc.updateConfig.mockImplementation(() => new Promise((res) => { resolveSave = res }))
    await renderLoadedEngine()

    fireEvent.change(screen.getAllByRole('slider')[0], { target: { value: '40' } })

    await userEvent.click(screen.getByRole('button', { name: 'Save Configuration' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByPlaceholderText(/Reason/), 'spec save')
    await userEvent.click(within(dialog).getByRole('button', { name: /save configuration/i }))

    const saveBtn = await screen.findByRole('button', { name: 'Saving…' })
    expect(saveBtn).toBeDisabled()

    await waitFor(() => {
      resolveSave?.({ ...CONFIG })
    })
    await screen.findByRole('button', { name: 'Save Configuration' })
  })
})
