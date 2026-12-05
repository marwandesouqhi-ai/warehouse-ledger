import { render, screen, waitFor, fireEvent, cleanup } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const saveModuleEnabled = vi.fn()
const logAuditEvent = vi.fn()

vi.mock('../../src/lib/modulesRepository', () => ({
  fetchModuleStates: vi.fn(async () => null),
  saveModuleEnabled: (...args: unknown[]) => saveModuleEnabled(...args),
}))
vi.mock('../../src/lib/auditLogger', () => ({ logAuditEvent: (...args: unknown[]) => logAuditEvent(...args) }))

import { ModulesManager } from '../../src/components/ModulesManager'
import { MODULE_MANIFESTS } from '../../src/modules/manifests'
import { getModuleStates, setModuleStates } from '../../src/modules/moduleStore'
import { ALL_ENABLED } from '../../src/modules/state'

const admin = { user: { id: 'admin-1', email: 'a@x.test' } }

beforeEach(() => {
  setModuleStates(ALL_ENABLED)
  saveModuleEnabled.mockReset()
  logAuditEvent.mockReset()
})
afterEach(cleanup)

describe('ModulesManager', () => {
  it('lists every module and locks the core ones', () => {
    render(<ModulesManager session={admin} />)
    expect(screen.getAllByRole('switch')).toHaveLength(MODULE_MANIFESTS.length)
    for (const m of MODULE_MANIFESTS) {
      const sw = screen.getByRole('switch', { name: new RegExp(m.name) })
      expect((sw as HTMLButtonElement).disabled).toBe(m.core)
    }
  })

  it('disables a module, updates the shared state and writes an audit event', async () => {
    saveModuleEnabled.mockResolvedValue({ ok: true })
    render(<ModulesManager session={admin} />)

    fireEvent.click(screen.getByRole('switch', { name: /المشتريات والتوريدات/ }))

    await waitFor(() => expect(getModuleStates().procurement).toBe(false))
    expect(saveModuleEnabled).toHaveBeenCalledWith('procurement', false)
    expect(screen.getByRole('switch', { name: /المشتريات والتوريدات/ }).getAttribute('aria-checked')).toBe('false')
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ entity_id: 'procurement', details: { module: 'procurement', enabled: false }, user: { id: 'admin-1', email: 'a@x.test' } }),
    )
  })

  it('keeps the old state and shows the error when saving fails', async () => {
    saveModuleEnabled.mockResolvedValue({ ok: false, error: 'ليست لديك صلاحية تعديل الموديولات.' })
    render(<ModulesManager session={admin} />)

    fireEvent.click(screen.getByRole('switch', { name: /التحليلات والمالية/ }))

    expect(await screen.findByText('ليست لديك صلاحية تعديل الموديولات.')).toBeTruthy()
    expect(getModuleStates().analytics).toBe(true)
    expect(logAuditEvent).not.toHaveBeenCalled()
  })
})
