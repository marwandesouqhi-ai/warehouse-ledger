import { canViewPage, getDashboardScope } from '../lib/permissions'
import { MODULE_MANIFESTS } from './manifests'
import { isMenuItemEnabled } from './state'
import type { ModuleId, ModuleManifest, ModuleMenuItem, ModuleStates, NavScope, NavSection, NavSectionSpec } from './types'

type AccessSession = Parameters<typeof getDashboardScope>[0]

const itemIndex = new Map<string, ModuleMenuItem>()
for (const m of MODULE_MANIFESTS) for (const item of m.menu) itemIndex.set(`${m.id}.${item.id}`, item)

export function getModule(id: string): ModuleManifest | undefined {
  return MODULE_MANIFESTS.find((m) => m.id === id)
}

export function getMenuItem(ref: string): ModuleMenuItem | undefined {
  return itemIndex.get(ref)
}

/**
 * How each dashboard scope composes the sidebar out of module menu items.
 * `full` shows one section per module; the single-department scopes fold the
 * relevant items into one section (with their own wording) as before.
 */
export const NAV_PROFILES: Record<NavScope, NavSectionSpec[]> = {
  full: [
    { id: 'overview', title: 'القيادة الاستراتيجية', alwaysShow: true, items: [{ ref: 'dashboard.home' }] },
    {
      id: 'warehouse',
      title: 'إدارة المخازن والتشغيل',
      items: [{ ref: 'warehouse.requests' }, { ref: 'warehouse.custody' }, { ref: 'warehouse.asset_history' }, { ref: 'warehouse.quality' }],
    },
    {
      id: 'procurement',
      title: 'المشتريات والتوريدات',
      items: [{ ref: 'procurement.purchases' }, { ref: 'procurement.suppliers' }, { ref: 'procurement.quotes' }, { ref: 'procurement.contracts' }],
    },
    {
      id: 'analytics_and_finance',
      title: 'التحليلات والموازنة',
      items: [{ ref: 'analytics.analytics' }, { ref: 'analytics.financial_reports' }, { ref: 'analytics.budget' }, { ref: 'analytics.reports' }],
    },
    {
      id: 'admin',
      title: 'الإدارة والأمان',
      items: [{ ref: 'administration.audit' }, { ref: 'administration.users' }, { ref: 'administration.chatbot_admin' }, { ref: 'administration.settings' }],
    },
  ],
  warehouse_only: [
    {
      id: 'warehouse',
      title: 'إدارة المخزن والتشغيل',
      alwaysShow: true,
      items: [
        { ref: 'dashboard.home', label: 'الرئيسية (لوحة المخازن)' },
        { ref: 'warehouse.requests' },
        { ref: 'warehouse.custody' },
        { ref: 'warehouse.asset_history' },
        { ref: 'analytics.analytics' },
        { ref: 'warehouse.quality', label: 'فحص الجودة' },
        { ref: 'analytics.reports', label: 'تقارير العهدة والمخزون' },
      ],
    },
  ],
  purchases_only: [
    {
      id: 'procurement',
      title: 'إدارة المشتريات والتوريدات',
      alwaysShow: true,
      items: [
        { ref: 'dashboard.home', label: 'الرئيسية (لوحة المشتريات)' },
        { ref: 'procurement.purchases' },
        { ref: 'procurement.suppliers' },
        { ref: 'procurement.quotes' },
        { ref: 'procurement.contracts' },
        { ref: 'analytics.reports', label: 'تقارير المشتريات والتوريد' },
      ],
    },
  ],
}

/** Sections every scope ends with. */
const COMMON_SECTIONS: NavSectionSpec[] = [
  { id: 'support', title: 'المساعدة والدعم', alwaysShow: true, skipPageCheck: true, items: [{ ref: 'support.notifications' }, { ref: 'support.support' }] },
]

/** Builds the sidebar for a session. Pure: same inputs, same output. */
export function buildNavSections(
  session: AccessSession,
  ctx: { qualityIssues: number; enabledModules?: ModuleStates },
): NavSection[] {
  const scope: NavScope = getDashboardScope(session)
  const specs = [...NAV_PROFILES[scope], ...COMMON_SECTIONS]
  const sections: NavSection[] = []

  for (const spec of specs) {
    const items: NavSection['items'] = []
    for (const { ref, label } of spec.items) {
      const item = itemIndex.get(ref)
      if (!item) throw new Error(`Unknown menu item "${ref}" in nav section "${spec.id}"`)
      if (ctx.enabledModules && !isMenuItemEnabled(ctx.enabledModules, ref.split('.')[0] as ModuleId, item)) continue
      if (!spec.skipPageCheck && item.page && !canViewPage(session, item.page)) continue
      const badge = item.badge === 'quality_issues' && ctx.qualityIssues > 0 ? `${ctx.qualityIssues}` : ''
      items.push({ to: item.to, label: label ?? item.label, mark: item.mark ?? badge, icon: item.icon })
    }
    if (items.length > 0 || spec.alwaysShow) sections.push({ id: spec.id, title: spec.title, items })
  }
  return sections
}
