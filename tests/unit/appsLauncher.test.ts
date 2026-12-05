import { describe, expect, it } from 'vitest'
import { buildAppCards } from '../../src/modules/apps'
import { ALL_ENABLED, isPathEnabled, moduleIdForPath } from '../../src/modules/state'
import type { ModuleStates } from '../../src/modules/types'

const session = (role: string) => ({ user: { id: `u-${role}`, app_metadata: { role } } }) as never
const off = (...ids: string[]): ModuleStates => ({ ...ALL_ENABLED, ...Object.fromEntries(ids.map((i) => [i, false])) }) as ModuleStates
const ids = (s: unknown, states: ModuleStates) => buildAppCards(s as never, states).map((c) => c.id)

describe('apps launcher cards', () => {
  it('system admin sees every module except the dashboard, in order', () => {
    expect(ids(session('system_admin'), ALL_ENABLED)).toEqual(['warehouse', 'procurement', 'analytics', 'administration', 'support'])
  })

  it('opens each card on its first permitted screen', () => {
    const cards = buildAppCards(session('system_admin'), ALL_ENABLED)
    expect(cards.find((c) => c.id === 'procurement')?.entry).toBe('/purchases')
    expect(cards.find((c) => c.id === 'warehouse')?.entry).toBe('/requests')
  })

  it('a procurement employee does not see warehouse or administration apps', () => {
    const got = ids(session('procurement_employee'), ALL_ENABLED)
    expect(got).toContain('procurement')
    expect(got).not.toContain('warehouse')
    expect(got).not.toContain('administration')
  })

  it('only lists screens the user may open', () => {
    const card = buildAppCards(session('procurement_employee'), ALL_ENABLED).find((c) => c.id === 'procurement')!
    expect(card.links.length).toBeGreaterThan(0)
    expect(card.links.map((l) => l.to)).toContain('/purchases')
  })

  it('a disabled module is shown greyed (no links) to a system admin', () => {
    const card = buildAppCards(session('system_admin'), off('procurement')).find((c) => c.id === 'procurement')!
    expect(card.enabled).toBe(false)
    expect(card.links).toEqual([])
    expect(card.entry).toBeNull()
  })

  it('a disabled module is hidden from people who cannot manage settings', () => {
    expect(ids(session('procurement_employee'), off('procurement'))).not.toContain('procurement')
  })

  it('shared reports remain reachable while analytics is off', () => {
    const card = buildAppCards(session('warehouse_employee'), off('analytics')).find((c) => c.id === 'analytics')
    expect(card?.links.map((l) => l.to)).toEqual(['/reports'])
  })
})

describe('/apps route', () => {
  it('belongs to the always-on dashboard module', () => {
    expect(moduleIdForPath('/apps')).toBe('dashboard')
    expect(isPathEnabled(off('warehouse', 'procurement', 'analytics'), '/apps')).toBe(true)
  })
})
