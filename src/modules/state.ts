import { MODULE_MANIFESTS } from './manifests'
import type { ModuleId, ModuleManifest, ModuleMenuItem, ModuleStates } from './types'

export const ALL_ENABLED: ModuleStates = Object.fromEntries(MODULE_MANIFESTS.map((m) => [m.id, true])) as ModuleStates

const byId = new Map<ModuleId, ModuleManifest>(MODULE_MANIFESTS.map((m) => [m.id, m]))

/** Turns raw DB rows into a full state map. Unknown ids are ignored; core modules are always on. */
export function parseModuleRows(rows: unknown): ModuleStates {
  const states: ModuleStates = { ...ALL_ENABLED }
  if (!Array.isArray(rows)) return states
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const { id, enabled } = row as { id?: unknown; enabled?: unknown }
    if (typeof id !== 'string' || typeof enabled !== 'boolean') continue
    const manifest = byId.get(id as ModuleId)
    if (!manifest || manifest.core) continue
    states[manifest.id] = enabled
  }
  return states
}

export type ToggleCheck = { ok: true } | { ok: false; reason: string }

/** Whether `id` may be switched to `next` given the current states. */
export function validateToggle(
  states: ModuleStates,
  id: ModuleId,
  next: boolean,
  manifests: ModuleManifest[] = MODULE_MANIFESTS,
): ToggleCheck {
  const lookup = manifests === MODULE_MANIFESTS ? byId : new Map(manifests.map((m) => [m.id, m]))
  const manifest = lookup.get(id)
  if (!manifest) return { ok: false, reason: 'موديول غير معروف.' }
  if (manifest.core && !next) return { ok: false, reason: `«${manifest.name}» موديول أساسي ولا يمكن تعطيله.` }
  if (next) {
    const missing = manifest.dependsOn.filter((dep) => !states[dep])
    if (missing.length > 0) {
      const names = missing.map((dep) => `«${lookup.get(dep)?.name ?? dep}»`).join('، ')
      return { ok: false, reason: `فعّل ${names} أولًا لأن «${manifest.name}» يعتمد عليه.` }
    }
  } else {
    const blockers = manifests.filter((m) => m.dependsOn.includes(id) && states[m.id])
    if (blockers.length > 0) {
      const names = blockers.map((m) => `«${m.name}»`).join('، ')
      return { ok: false, reason: `عطّل ${names} أولًا لأنه يعتمد على «${manifest.name}».` }
    }
  }
  return { ok: true }
}

/** A screen is available while its owner module, or any module it is shared with, is enabled. */
export function isMenuItemEnabled(states: ModuleStates, owner: ModuleId, item: ModuleMenuItem): boolean {
  if (states[owner] !== false) return true
  return (item.sharedWith ?? []).some((id) => states[id] !== false)
}

const pathOwners: Array<{ prefix: string; id: ModuleId; sharedWith: ModuleId[] }> = []
for (const m of MODULE_MANIFESTS) {
  for (const item of m.menu) if (item.to !== '/') pathOwners.push({ prefix: item.to, id: m.id, sharedWith: item.sharedWith ?? [] })
  for (const alias of m.aliasPaths ?? []) pathOwners.push({ prefix: alias, id: m.id, sharedWith: [] })
}
pathOwners.sort((a, b) => b.prefix.length - a.prefix.length)

function ownerOfPath(path: string) {
  const clean = path.split('?')[0].split('#')[0].replace(/\/$/, '') || '/'
  if (clean === '/') return { id: 'dashboard' as ModuleId, sharedWith: [] as ModuleId[] }
  return pathOwners.find((o) => clean === o.prefix || clean.startsWith(o.prefix + '/'))
}

/** Module that owns a route, or undefined for paths no module claims (login, 404...). */
export function moduleIdForPath(path: string): ModuleId | undefined {
  return ownerOfPath(path)?.id
}

export function isPathEnabled(states: ModuleStates, path: string): boolean {
  const owner = ownerOfPath(path)
  if (!owner) return true
  return states[owner.id] !== false || owner.sharedWith.some((id) => states[id] !== false)
}

// ─── Dashboard tabs ──────────────────────────────────────────────────────────
export type DashboardTab = 'all' | 'procurement' | 'movements' | 'custody'

/** Module a dashboard tab depends on (null = the combined view). */
export function dashboardTabModule(tab: DashboardTab): ModuleId | null {
  if (tab === 'procurement') return 'procurement'
  if (tab === 'movements' || tab === 'custody') return 'warehouse'
  return null
}

/** Falls back to the combined view when the selected tab's module is disabled. */
export function resolveDashboardTab(tab: DashboardTab, states: ModuleStates): DashboardTab {
  const module = dashboardTabModule(tab)
  return module && states[module] === false ? 'all' : tab
}
