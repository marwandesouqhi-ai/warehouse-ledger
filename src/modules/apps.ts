import type { LucideIcon } from 'lucide-react'
import { canViewPage, getDashboardScope } from '../lib/permissions'
import { MODULE_MANIFESTS } from './manifests'
import { isMenuItemEnabled } from './state'
import type { ModuleId, ModuleStates } from './types'

type AccessSession = Parameters<typeof getDashboardScope>[0]

export interface AppCardLink {
  to: string
  label: string
  icon: LucideIcon
}

export interface AppCard {
  id: ModuleId
  name: string
  description: string
  icon: LucideIcon
  enabled: boolean
  core: boolean
  /** Screens of this module the user may open right now. */
  links: AppCardLink[]
  /** Where the card opens; null when there is nothing to open (disabled module). */
  entry: string | null
}

/**
 * Cards for the apps screen. A user sees a module when at least one of its screens is
 * permitted to them. A disabled module with no screen left to open is shown (greyed) only to
 * people who can reach the settings where it is re-enabled; everyone else does not see it.
 * The dashboard module is the home screen itself, so it has no card.
 */
export function buildAppCards(session: AccessSession, states: ModuleStates): AppCard[] {
  const canManage = canViewPage(session, 'settings')
  const cards: AppCard[] = []

  for (const m of [...MODULE_MANIFESTS].sort((a, b) => a.order - b.order)) {
    if (m.id === 'dashboard') continue
    const permitted = m.menu.filter((item) => !item.page || canViewPage(session, item.page))
    if (permitted.length === 0) continue

    const enabled = states[m.id] !== false
    const links = permitted
      .filter((item) => isMenuItemEnabled(states, m.id, item))
      .map((item) => ({ to: item.to, label: item.label, icon: item.icon }))

    // A disabled module still shows the screens other enabled modules share (e.g. reports).
    if (links.length === 0 && !canManage) continue
    cards.push({ id: m.id, name: m.name, description: m.description, icon: m.icon, enabled, core: m.core, links, entry: links[0]?.to ?? null })
  }
  return cards
}
