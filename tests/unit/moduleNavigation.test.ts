import { describe, expect, it } from 'vitest'
import {
  BarChart3,
  Bell,
  Bot,
  Building2,
  CircleDollarSign,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  Headphones,
  History,
  LayoutDashboard,
  Settings2,
  ShieldAlert,
  ShoppingCart,
  UsersRound,
} from 'lucide-react'
import { canAccessRoute, canViewPage, getDashboardScope, MATRIX_PAGES } from '../../src/lib/permissions'
import { ROUTE_METADATA_MAP } from '../../src/lib/routeMetadata'
import { MODULE_MANIFESTS } from '../../src/modules/manifests'
import { buildNavSections, NAV_PROFILES, getMenuItem } from '../../src/modules/navigation'

type Session = Parameters<typeof getDashboardScope>[0]
type Item = { to: string; label: string; mark: string; icon: unknown }
type Section = { id: string; title: string; items: Item[] }

const session = (role: string, access?: unknown) =>
  ({ user: { id: `u-${role}`, app_metadata: { role, ...(access ? { access } : {}) } } }) as never as Session

/**
 * Frozen copy of the sidebar logic that lived inline in App.tsx before the module registry.
 * It is the behavioural spec: the registry-driven builder must produce identical output.
 */
function legacyNavSections(s: Session, totalQualityIssues: number): Section[] {
  const sections: Section[] = []
  const scope = getDashboardScope(s)
  if (scope === 'purchases_only') {
    sections.push({
      id: 'procurement',
      title: 'إدارة المشتريات والتوريدات',
      items: [
        { to: '/', label: 'الرئيسية (لوحة المشتريات)', mark: '', icon: LayoutDashboard },
        { to: '/purchases', label: 'فواتير وتوريدات الشراء', mark: '', icon: ShoppingCart },
        { to: '/purchases/suppliers', label: 'إدارة الموردين والشركات', mark: '', icon: Building2 },
        { to: '/purchases/quotes', label: 'عروض الأسعار وأوامر الشراء', mark: '', icon: FileSpreadsheet },
        { to: '/purchases/contracts', label: 'عقود الموردين', mark: '', icon: FileText },
        { to: '/reports', label: 'تقارير المشتريات والتوريد', mark: '', icon: FileSpreadsheet },
      ],
    })
  } else if (scope === 'warehouse_only') {
    const items: Item[] = [{ to: '/', label: 'الرئيسية (لوحة المخازن)', mark: '', icon: LayoutDashboard }]
    if (canViewPage(s, 'requests')) items.push({ to: '/requests', label: 'طلبات الصرف الداخلي', mark: '', icon: ClipboardList })
    if (canViewPage(s, 'custody')) items.push({ to: '/custody', label: 'عهدة المخازن وأصول الكليات', mark: '', icon: Building2 })
    if (canViewPage(s, 'asset_history')) items.push({ to: '/asset-history', label: 'سجل حركة الأصول', mark: '', icon: History })
    if (canViewPage(s, 'analytics')) items.push({ to: '/analytics', label: 'تحليلات المخزون والدوران', mark: '', icon: BarChart3 })
    if (canViewPage(s, 'quality')) items.push({ to: '/quality', label: 'فحص الجودة', mark: totalQualityIssues > 0 ? `${totalQualityIssues}` : '', icon: ShieldAlert })
    if (canViewPage(s, 'reports')) items.push({ to: '/reports', label: 'تقارير العهدة والمخزون', mark: '', icon: FileSpreadsheet })
    sections.push({ id: 'warehouse', title: 'إدارة المخزن والتشغيل', items })
  } else {
    sections.push({ id: 'overview', title: 'القيادة الاستراتيجية', items: [{ to: '/', label: 'الرئيسية (المنظومة الموحدة)', mark: '', icon: LayoutDashboard }] })

    const wh: Item[] = []
    if (canViewPage(s, 'requests')) wh.push({ to: '/requests', label: 'طلبات الصرف الداخلي', mark: '', icon: ClipboardList })
    if (canViewPage(s, 'custody')) wh.push({ to: '/custody', label: 'عهدة المخازن وأصول الكليات', mark: '', icon: Building2 })
    if (canViewPage(s, 'asset_history')) wh.push({ to: '/asset-history', label: 'سجل حركة الأصول', mark: '', icon: History })
    if (canViewPage(s, 'quality')) wh.push({ to: '/quality', label: 'فحص جودة المخزون', mark: totalQualityIssues > 0 ? `${totalQualityIssues}` : '', icon: ShieldAlert })
    if (wh.length) sections.push({ id: 'warehouse', title: 'إدارة المخازن والتشغيل', items: wh })

    const pr: Item[] = []
    if (canViewPage(s, 'purchases')) {
      pr.push({ to: '/purchases', label: 'فواتير وتوريدات الشراء', mark: '', icon: ShoppingCart })
      pr.push({ to: '/purchases/suppliers', label: 'إدارة الموردين والشركات', mark: '', icon: Building2 })
      pr.push({ to: '/purchases/quotes', label: 'عروض الأسعار وأوامر الشراء', mark: '', icon: FileSpreadsheet })
      pr.push({ to: '/purchases/contracts', label: 'عقود الموردين', mark: '', icon: FileText })
    }
    if (pr.length) sections.push({ id: 'procurement', title: 'المشتريات والتوريدات', items: pr })

    const an: Item[] = []
    if (canViewPage(s, 'analytics')) an.push({ to: '/analytics', label: 'تحليلات المخزون والدوران', mark: '', icon: BarChart3 })
    if (canViewPage(s, 'financial_reports')) an.push({ to: '/financial-reports', label: 'التقارير المالية الدورية', mark: '', icon: FileSpreadsheet })
    if (canViewPage(s, 'budget')) an.push({ to: '/budget', label: 'الميزانية والتخطيط', mark: '', icon: CircleDollarSign })
    if (canViewPage(s, 'reports')) an.push({ to: '/reports', label: 'التقارير الشاملة', mark: '', icon: FileSpreadsheet })
    if (an.length) sections.push({ id: 'analytics_and_finance', title: 'التحليلات والموازنة', items: an })

    const ad: Item[] = []
    if (canViewPage(s, 'audit')) ad.push({ to: '/audit', label: 'سجل العمليات والتدقيق', mark: '', icon: History })
    if (canViewPage(s, 'users')) ad.push({ to: '/users', label: 'المستخدمون والصلاحيات', mark: '', icon: UsersRound })
    if (canViewPage(s, 'chatbot_admin')) ad.push({ to: '/chatbot-admin', label: 'إدارة وتوجيه المساعد الذكي', mark: 'AI', icon: Bot })
    if (canViewPage(s, 'settings')) ad.push({ to: '/settings', label: 'إعدادات المؤسسة', mark: '', icon: Settings2 })
    if (ad.length) sections.push({ id: 'admin', title: 'الإدارة والأمان', items: ad })
  }
  sections.push({
    id: 'support',
    title: 'المساعدة والدعم',
    items: [
      { to: '/notifications', label: 'نظام الإشعارات', mark: '', icon: Bell },
      { to: '/support', label: 'الدعم الفني', mark: '', icon: Headphones },
    ],
  })
  return sections
}

const roles = [
  'system_admin', 'admin', 'editor', 'viewer',
  'warehouse_admin', 'warehouse_employee', 'warehouse_staff',
  'procurement_admin', 'procurement_employee', 'purchasing_staff',
]

const matrices: Array<[string, unknown]> = [
  ['custody-only', { pages: { custody: { view: true }, reports: { view: true } } }],
  ['purchases-only', { pages: { purchases: { view: true } } }],
  ['both', { pages: { custody: { view: true }, purchases: { view: true }, analytics: { view: true }, budget: { view: true } } }],
  ['nothing', { pages: {} }],
  ['everything', { pages: Object.fromEntries(MATRIX_PAGES.map((p) => [p.key, { view: true, create: true, update: true, delete: true }])) }],
]

// Matrices where the old sidebar was already consistent with the route guard. The others
// (purchases without suppliers/quotes/contracts) intentionally differ now — see the next block.
const legacyComparableMatrices = matrices.filter(([name]) => ['custody-only', 'nothing', 'everything'].includes(name))

describe('module-driven sidebar equals the legacy inline sidebar', () => {
  const profiles: Array<[string, Session]> = [
    ['no session', null],
    ...roles.map((r): [string, Session] => [`role:${r}`, session(r)]),
    ...roles.flatMap((r) => legacyComparableMatrices.map(([name, m]): [string, Session] => [`role:${r} + matrix:${name}`, session(r, m)])),
  ]

  for (const issues of [0, 7]) {
    for (const [name, s] of profiles) {
      it(`${name} (quality issues: ${issues})`, () => {
        expect(buildNavSections(s, { qualityIssues: issues })).toEqual(legacyNavSections(s, issues))
      })
    }
  }
})

describe('module registry integrity', () => {
  const allItems = MODULE_MANIFESTS.flatMap((m) => m.menu.map((i) => ({ ref: `${m.id}.${i.id}`, item: i })))

  it('has unique module ids and unique item refs', () => {
    expect(new Set(MODULE_MANIFESTS.map((m) => m.id)).size).toBe(MODULE_MANIFESTS.length)
    expect(new Set(allItems.map((x) => x.ref)).size).toBe(allItems.length)
  })

  it('only depends on modules that exist and never on itself', () => {
    const ids = new Set(MODULE_MANIFESTS.map((m) => m.id))
    for (const m of MODULE_MANIFESTS) {
      for (const dep of m.dependsOn) {
        expect(ids.has(dep)).toBe(true)
        expect(dep).not.toBe(m.id)
      }
    }
  })

  it('every nav profile reference resolves to a menu item', () => {
    for (const specs of Object.values(NAV_PROFILES)) {
      for (const spec of specs) for (const { ref } of spec.items) expect(getMenuItem(ref), ref).toBeDefined()
    }
  })

  it('every menu route has route metadata', () => {
    for (const { ref, item } of allItems) expect(ROUTE_METADATA_MAP[item.to], `${ref} -> ${item.to}`).toBeDefined()
  })

  it('every access-matrix page belongs to a module (needed to enable/disable modules later)', () => {
    const routes = new Set(allItems.map((x) => x.item.to))
    // /imports is reached from inside the custody screen, not from the menu.
    const reachedFromInside = new Set(['/imports'])
    for (const p of MATRIX_PAGES) {
      expect(routes.has(p.route) || reachedFromInside.has(p.route), `${p.key} (${p.route})`).toBe(true)
    }
  })
})

describe('sidebar never offers a screen the route guard would refuse', () => {
  const allProfiles: Array<[string, Session]> = [
    ...roles.map((r): [string, Session] => [`role:${r}`, session(r)]),
    ...roles.flatMap((r) => matrices.map(([name, m]): [string, Session] => [`role:${r} + matrix:${name}`, session(r, m)])),
  ]

  for (const [name, s] of allProfiles) {
    it(name, () => {
      for (const section of buildNavSections(s, { qualityIssues: 0 })) {
        for (const item of section.items) expect(canAccessRoute(s, item.to), `${item.to} in ${section.id}`).toBe(true)
      }
    })
  }
})

describe('suppliers, quotes and contracts follow their own matrix pages', () => {
  const withPages = (pages: Record<string, { view: boolean }>) => session('admin', { pages })
  const routesOf = (s: Session) => buildNavSections(s, { qualityIssues: 0 }).flatMap((sec) => sec.items.map((i) => i.to))

  it('canViewPage resolves to the canonical route, not the legacy redirect', () => {
    const s = withPages({ purchases: { view: true }, suppliers: { view: true } })
    expect(canViewPage(s, 'suppliers')).toBe(true)
    expect(canViewPage(s, 'quotes')).toBe(false)
    expect(canViewPage(s, 'contracts')).toBe(false)
    expect(canAccessRoute(s, '/purchases/suppliers')).toBe(true)
    expect(canAccessRoute(s, '/purchases/quotes')).toBe(false)
  })

  it('shows only the procurement screens the user was granted', () => {
    const routes = routesOf(withPages({ purchases: { view: true }, suppliers: { view: true } }))
    expect(routes).toContain('/purchases')
    expect(routes).toContain('/purchases/suppliers')
    expect(routes).not.toContain('/purchases/quotes')
    expect(routes).not.toContain('/purchases/contracts')
  })

  it('hides all three when only the invoices page is granted', () => {
    const routes = routesOf(withPages({ purchases: { view: true } }))
    expect(routes).toContain('/purchases')
    for (const r of ['/purchases/suppliers', '/purchases/quotes', '/purchases/contracts']) expect(routes).not.toContain(r)
  })

  it('role defaults without a matrix are unchanged for procurement and warehouse roles', () => {
    for (const r of ['procurement_admin', 'procurement_employee', 'purchasing_staff', 'admin']) {
      const s = session(r)
      for (const p of ['suppliers', 'quotes', 'contracts']) expect(canViewPage(s, p), `${r}/${p}`).toBe(true)
    }
    for (const r of ['warehouse_admin', 'warehouse_employee', 'warehouse_staff', 'editor']) {
      const s = session(r)
      for (const p of ['suppliers', 'quotes', 'contracts']) expect(canViewPage(s, p), `${r}/${p}`).toBe(false)
    }
  })
})
