import type { LucideIcon } from 'lucide-react'

export type ModuleId = 'dashboard' | 'warehouse' | 'procurement' | 'analytics' | 'administration' | 'support'

/** Dynamic badges a menu item can show next to its label. */
export type ModuleBadge = 'quality_issues'

export interface ModuleMenuItem {
  /** Unique inside its module; referenced from navigation profiles as `module.item`. */
  id: string
  to: string
  label: string
  icon: LucideIcon
  /** Key checked with canViewPage(); absent = always visible to a signed-in user. */
  page?: string
  /** Static mark shown beside the label (e.g. "AI"). */
  mark?: string
  badge?: ModuleBadge
  /** Other modules that also use this screen; it stays reachable while any of them (or the owner) is enabled. */
  sharedWith?: ModuleId[]
}

export interface ModuleManifest {
  id: ModuleId
  name: string
  description: string
  icon: LucideIcon
  /** Display order on the (future) apps screen. */
  order: number
  /** Modules that must be enabled for this one to work. */
  dependsOn: ModuleId[]
  /** Core modules can never be disabled. */
  core: boolean
  menu: ModuleMenuItem[]
  /** Extra route prefixes owned by this module that are not menu entries (aliases, inner screens). */
  aliasPaths?: string[]
  /** Database tables owned by this module; the RLS gate migration must cover exactly these. */
  dataTables?: string[]
}

/** enabled flag per module; a missing module counts as enabled. */
export type ModuleStates = Record<ModuleId, boolean>

export type NavScope = 'full' | 'warehouse_only' | 'purchases_only'

export interface NavItemRef {
  /** `module.item` */
  ref: string
  /** Overrides the manifest label for this view only. */
  label?: string
}

export interface NavSectionSpec {
  id: string
  title: string
  items: NavItemRef[]
  /** true = do not apply the page-permission check (scope already limits the view). */
  skipPageCheck?: boolean
  /** true = render even when every item was filtered out. */
  alwaysShow?: boolean
}

export interface NavSection {
  id: string
  title: string
  items: Array<{ to: string; label: string; mark: string; icon: LucideIcon }>
}
