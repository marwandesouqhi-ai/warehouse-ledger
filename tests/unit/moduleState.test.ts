import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MODULE_MANIFESTS } from '../../src/modules/manifests'
import { buildNavSections } from '../../src/modules/navigation'
import { ALL_ENABLED, isPathEnabled, moduleIdForPath, parseModuleRows, resolveDashboardTab, validateToggle } from '../../src/modules/state'
import type { ModuleManifest, ModuleStates } from '../../src/modules/types'

const session = (role: string) => ({ user: { id: `u-${role}`, app_metadata: { role } } }) as never
const off = (...ids: string[]): ModuleStates => ({ ...ALL_ENABLED, ...Object.fromEntries(ids.map((i) => [i, false])) }) as ModuleStates

describe('parseModuleRows', () => {
  it('defaults everything to enabled when rows are missing or malformed', () => {
    expect(parseModuleRows(undefined)).toEqual(ALL_ENABLED)
    expect(parseModuleRows('x')).toEqual(ALL_ENABLED)
    expect(parseModuleRows([null, 3, { id: 'warehouse' }, { enabled: false }])).toEqual(ALL_ENABLED)
  })

  it('applies known rows and ignores unknown ids', () => {
    const states = parseModuleRows([{ id: 'procurement', enabled: false }, { id: 'ghost', enabled: false }])
    expect(states.procurement).toBe(false)
    expect(states.warehouse).toBe(true)
    expect(Object.keys(states).sort()).toEqual(MODULE_MANIFESTS.map((m) => m.id).sort())
  })

  it('never lets a core module be disabled, even if the server row says so', () => {
    const states = parseModuleRows(MODULE_MANIFESTS.filter((m) => m.core).map((m) => ({ id: m.id, enabled: false })))
    for (const m of MODULE_MANIFESTS.filter((x) => x.core)) expect(states[m.id]).toBe(true)
  })
})

describe('validateToggle', () => {
  it('refuses to disable a core module', () => {
    const r = validateToggle(ALL_ENABLED, 'administration', false)
    expect(r.ok).toBe(false)
  })

  it('allows toggling an independent module both ways', () => {
    expect(validateToggle(ALL_ENABLED, 'procurement', false)).toEqual({ ok: true })
    expect(validateToggle(off('procurement'), 'procurement', true)).toEqual({ ok: true })
  })

  it('enforces dependencies in both directions', () => {
    const fake: ModuleManifest[] = [
      { ...MODULE_MANIFESTS[1], id: 'warehouse', dependsOn: [], core: false },
      { ...MODULE_MANIFESTS[2], id: 'procurement', dependsOn: ['warehouse'], core: false },
    ]
    const both = { ...ALL_ENABLED }
    expect(validateToggle(both, 'warehouse', false, fake).ok).toBe(false) // procurement still needs it
    expect(validateToggle(off('warehouse'), 'procurement', true, fake).ok).toBe(false) // needs warehouse on
    expect(validateToggle(off('procurement'), 'warehouse', false, fake)).toEqual({ ok: true })
  })

  it('rejects unknown modules', () => {
    expect(validateToggle(ALL_ENABLED, 'ghost' as never, false).ok).toBe(false)
  })
})

describe('moduleIdForPath / isPathEnabled', () => {
  it('maps menu routes, nested routes and aliases to their module', () => {
    expect(moduleIdForPath('/')).toBe('dashboard')
    expect(moduleIdForPath('/custody')).toBe('warehouse')
    expect(moduleIdForPath('/custody/anything')).toBe('warehouse')
    expect(moduleIdForPath('/purchases/suppliers')).toBe('procurement')
    expect(moduleIdForPath('/purchases?tab=add')).toBe('procurement')
    expect(moduleIdForPath('/suppliers')).toBe('procurement')
    expect(moduleIdForPath('/imports')).toBe('warehouse')
    expect(moduleIdForPath('/reports')).toBe('analytics')
    expect(moduleIdForPath('/telegram-bot')).toBe('administration')
    expect(moduleIdForPath('/nope')).toBeUndefined()
  })

  it('does not confuse similar prefixes', () => {
    expect(moduleIdForPath('/custodyx')).toBeUndefined()
    expect(moduleIdForPath('/purchasesish')).toBeUndefined()
  })

  it('blocks only the paths of disabled modules', () => {
    const states = off('procurement')
    expect(isPathEnabled(states, '/purchases/quotes')).toBe(false)
    expect(isPathEnabled(states, '/custody')).toBe(true)
    expect(isPathEnabled(states, '/does-not-exist')).toBe(true)
  })

  it('every menu route is owned by exactly the module that lists it', () => {
    for (const m of MODULE_MANIFESTS) for (const item of m.menu) expect(moduleIdForPath(item.to), item.to).toBe(m.id)
  })
})

describe('navigation with disabled modules', () => {
  const routesOf = (s: unknown, states: ModuleStates) =>
    buildNavSections(s as never, { qualityIssues: 0, enabledModules: states }).flatMap((sec) => sec.items.map((i) => i.to))

  it('hides every item of a disabled module and keeps the rest', () => {
    const routes = routesOf(session('system_admin'), off('procurement'))
    expect(routes.some((r) => r.startsWith('/purchases'))).toBe(false)
    expect(routes).toContain('/custody')
    expect(routes).toContain('/settings')
  })

  it('drops a section entirely when all of its modules are disabled', () => {
    const sections = buildNavSections(session('system_admin'), { qualityIssues: 0, enabledModules: off('warehouse') })
    expect(sections.find((s) => s.id === 'warehouse')).toBeUndefined()
  })

  it('works for single-department scopes too', () => {
    const routes = routesOf(session('warehouse_employee'), off('analytics'))
    expect(routes).not.toContain('/analytics')
    expect(routes).toContain('/reports') // shared with the warehouse module, which is still on
    expect(routes).toContain('/custody')
  })

  it('without states passed, nothing is hidden', () => {
    const sections = buildNavSections(session('system_admin'), { qualityIssues: 0 })
    expect(sections.flatMap((s) => s.items).some((i) => i.to === '/purchases')).toBe(true)
  })
})

describe('app_modules migration stays in sync with the manifests', () => {
  const sql = readFileSync('supabase/migrations/20261205110000_app_modules.sql', 'utf8')

  it('allows exactly the manifest ids', () => {
    const idCheck = /CHECK \(id IN \(([^)]*)\)\)/.exec(sql)![1]
    const ids = [...idCheck.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort()
    expect(ids).toEqual(MODULE_MANIFESTS.map((m) => m.id).sort())
  })

  it('protects exactly the core modules from being disabled', () => {
    const coreCheck = /enabled OR id NOT IN \(([^)]*)\)/.exec(sql)![1]
    const core = [...coreCheck.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort()
    expect(core).toEqual(MODULE_MANIFESTS.filter((m) => m.core).map((m) => m.id).sort())
  })

  it('only a system admin can write, and nobody can delete', () => {
    expect(sql).toMatch(/FOR UPDATE TO authenticated[\s\S]*is_system_admin/)
    expect(sql).not.toMatch(/FOR DELETE|GRANT[^;]*DELETE[^;]*TO authenticated/i)
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/)
  })
})

describe('shared screens (reports)', () => {
  it('stay reachable while any module that uses them is enabled', () => {
    expect(isPathEnabled(off('analytics'), '/reports')).toBe(true)
    expect(isPathEnabled(off('analytics', 'warehouse'), '/reports')).toBe(true) // procurement still on
    expect(isPathEnabled(off('analytics', 'procurement'), '/reports')).toBe(true) // warehouse still on
    expect(isPathEnabled(off('analytics', 'warehouse', 'procurement'), '/reports')).toBe(false)
  })

  it('procurement staff keep their reports link when analytics is disabled', () => {
    const routes = buildNavSections(session('procurement_employee'), { qualityIssues: 0, enabledModules: off('analytics') })
      .flatMap((s) => s.items.map((i) => i.to))
    expect(routes).toContain('/reports')
  })

  it('do not leak the other analytics screens', () => {
    expect(isPathEnabled(off('analytics'), '/budget')).toBe(false)
    expect(isPathEnabled(off('analytics'), '/financial-reports')).toBe(false)
    expect(isPathEnabled(off('analytics'), '/analytics')).toBe(false)
  })
})

describe('dashboard tabs follow module state', () => {
  it('keeps a tab whose module is enabled', () => {
    expect(resolveDashboardTab('procurement', ALL_ENABLED)).toBe('procurement')
    expect(resolveDashboardTab('custody', ALL_ENABLED)).toBe('custody')
    expect(resolveDashboardTab('all', off('procurement', 'warehouse'))).toBe('all')
  })

  it('falls back to the combined view when the tab module is off', () => {
    expect(resolveDashboardTab('procurement', off('procurement'))).toBe('all')
    expect(resolveDashboardTab('movements', off('warehouse'))).toBe('all')
    expect(resolveDashboardTab('custody', off('warehouse'))).toBe('all')
    expect(resolveDashboardTab('movements', off('procurement'))).toBe('movements')
  })
})

describe('module RLS gate migration stays in sync with the manifests', () => {
  const sql = readFileSync('supabase/migrations/20261205120000_module_rls_gate.sql', 'utf8')
  const policyRe =
    /CREATE POLICY module_gate ON public\.(\w+) AS RESTRICTIVE FOR ALL TO authenticated\s+USING \(\(SELECT public\.is_module_enabled\('(\w+)'\)\)\)\s+WITH CHECK \(\(SELECT public\.is_module_enabled\('(\w+)'\)\)\);/g
  const policies = [...sql.matchAll(policyRe)].map((m) => ({ table: m[1], using: m[2], check: m[3] }))
  const byTable = (a: { table: string }, b: { table: string }) => a.table.localeCompare(b.table)

  it('gates every declared data table with its own module, for reads and writes', () => {
    const expected = MODULE_MANIFESTS.flatMap((m) => (m.dataTables ?? []).map((table) => ({ table, using: m.id, check: m.id })))
    expect([...policies].sort(byTable)).toEqual([...expected].sort(byTable))
  })

  it('never gates a core module, and every CREATE POLICY was recognised', () => {
    for (const m of MODULE_MANIFESTS.filter((x) => x.core)) expect(m.dataTables ?? []).toEqual([])
    expect(policies.length).toBe((sql.match(/CREATE POLICY/g) ?? []).length)
  })

  it('treats a missing module row as enabled and is not callable by anon', () => {
    expect(sql).toContain('COALESCE((SELECT enabled FROM public.app_modules WHERE id = p_module), true)')
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.is_module_enabled(text) FROM PUBLIC, anon;')
  })

  it('has a rollback that drops every policy it creates', () => {
    const rollback = readFileSync('supabase/rollbacks/20261205120000_module_rls_gate.rollback.sql', 'utf8')
    for (const p of policies) expect(rollback).toContain(`DROP POLICY IF EXISTS module_gate ON public.${p.table};`)
  })
})
