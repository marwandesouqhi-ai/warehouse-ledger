import { useMemo, useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import {
  Building2,
  FileSpreadsheet,
  FileCheck2,
  Printer,
  Download,
  Warehouse,
  ShieldCheck,
  Wrench,
  AlertTriangle,
  ClipboardList,
  Search,
  ExternalLink,
  CheckCircle2,
  Calculator,
  ClipboardCheck,
  ShoppingCart,
  Receipt,
  Sparkles,
  FileText,
} from 'lucide-react'

import {
  exportComprehensiveCustodyWorkbook,
  exportCustodyToExcel,
  getWarehouseStats,
  fetchCustodyItemsFromCloud,
  loadCustodyItems,
  WAREHOUSES,
  type CustodyItem,
  type WarehouseDefinition,
} from '../lib/custody'
import { getCairoDateString } from '../lib/dateUtils'
import { formatCurrency } from '../lib/currency'
import { safePrint } from '../lib/printUtils'
import type { FixtureMovement } from '../lib/fixture'
import { getDashboardScope } from '../lib/permissions'
import { extractSuppliersFromMovements } from '../lib/suppliersRepository'
import { loadAppSettings, type AppSettings } from '../lib/settings'
import { sanitizeSpreadsheetCell } from '../lib/security'
import { AnimatePresence } from 'motion/react'
import { OfficialDisbursementPermitModal } from '../components/OfficialDisbursementPermitModal'
import { InventorySettlementModal } from '../components/InventorySettlementModal'
import { TechnicalInspectionModal } from '../components/TechnicalInspectionModal'
import { OfficialInventoryReportModal } from '../components/OfficialInventoryReportModal'

interface ReportsPageProps {
  movements?: FixtureMovement[]
  currency?: AppSettings['currency']
  settings?: AppSettings
  session?: Session | null
  custodyItems?: CustodyItem[]
  onExportMovements?: () => void
}

export default function ReportsPage({
  movements = [],
  currency: propCurrency,
  settings: propSettings,
  session,
  custodyItems: propCustodyItems,
  onExportMovements,
}: ReportsPageProps) {
  const navigate = useNavigate()
  const settings = propSettings || loadAppSettings()
  const currency = propCurrency || settings.currency || 'EGP'
  const scope = getDashboardScope(session)
  const [reportsDepartment, setReportsDepartment] = useState<'warehouse' | 'procurement'>(
    scope === 'purchases_only' ? 'procurement' : 'warehouse'
  )
  const [searchTerm, setSearchTerm] = useState('')

  // Procurement specific calculations
  const purchaseMovements = useMemo(() => {
    return movements.filter((m) => (Number(m.qin) || 0) > 0)
  }, [movements])

  const procurementSuppliers = useMemo(() => {
    return extractSuppliersFromMovements(movements)
  }, [movements])

  const procurementStats = useMemo(() => {
    let totalSpend = 0
    for (const m of purchaseMovements) {
      totalSpend += (Number(m.qin) || 0) * (Number(m.price) || 0)
    }
    const avgInvoice = purchaseMovements.length > 0 ? totalSpend / purchaseMovements.length : 0
    return {
      totalSpend,
      count: purchaseMovements.length,
      suppliersCount: procurementSuppliers.length,
      avgInvoice,
    }
  }, [purchaseMovements, procurementSuppliers])

  const filteredPurchases = useMemo(() => {
    if (!searchTerm.trim()) return purchaseMovements
    const q = searchTerm.toLowerCase().trim()
    return purchaseMovements.filter((m) =>
      (m.inv && String(m.inv).toLowerCase().includes(q)) ||
      (m.from && String(m.from).toLowerCase().includes(q)) ||
      (m.item && String(m.item).toLowerCase().includes(q)) ||
      (m.date && String(m.date).toLowerCase().includes(q))
    )
  }, [purchaseMovements, searchTerm])

  async function exportProcurementInvoicesExcel() {
    const XLSX = await import('xlsx')
    const rows = purchaseMovements.map((m, idx) => ({
      'م': idx + 1,
      'تاريخ التوريد': sanitizeSpreadsheetCell(m.date || '—'),
      'رقم الفاتورة': sanitizeSpreadsheetCell(m.inv || '—'),
      'المورد / الشركة': sanitizeSpreadsheetCell(m.from || '—'),
      'الصنف': sanitizeSpreadsheetCell(m.item || '—'),
      'الكمية الواردة': Number(m.qin) || 0,
      'سعر الوحدة': Number(m.price) || 0,
      'القيمة الإجمالية': (Number(m.qin) || 0) * (Number(m.price) || 0),
      'ملاحظات': sanitizeSpreadsheetCell(m.notes || ''),
    }))
    const wb = XLSX.utils.book_new()
    const ws = XLSX.utils.json_to_sheet(rows)
    XLSX.utils.book_append_sheet(wb, ws, 'فواتير وتوريدات المشتريات')
    XLSX.writeFile(wb, `سجل_فواتير_المشتريات_${getCairoDateString()}.xlsx`)
  }

  async function exportSuppliersStatementExcel() {
    const XLSX = await import('xlsx')
    const rows = procurementSuppliers.map((s, idx) => ({
      'م': idx + 1,
      'اسم المورد / الشركة': sanitizeSpreadsheetCell(s.name),
      'تصنيف التوريد': sanitizeSpreadsheetCell(s.category || 'عام'),
      'فواتير الشراء': s.invoices_count,
      'أوامر الشراء': s.po_count,
      'إجمالي الإنفاق المالي': s.total_spend,
      'حالة الاعتماد': s.status === 'active' ? 'معتمد نشط' : s.status === 'under_review' ? 'تحت المراجعة' : 'معلق',
      'مسؤول الاتصال': sanitizeSpreadsheetCell(s.contact_name || '—'),
      'رقم الهاتف': sanitizeSpreadsheetCell(s.phone || '—'),
      'السجل التجاري': sanitizeSpreadsheetCell(s.commercial_register || '—'),
    }))
    const wb = XLSX.utils.book_new()
    const ws = XLSX.utils.json_to_sheet(rows)
    XLSX.utils.book_append_sheet(wb, ws, 'كشف الموردين المعتمدين')
    XLSX.writeFile(wb, `كشف_الموردين_المعتمدين_${getCairoDateString()}.xlsx`)
  }

  const [items, setItems] = useState<CustodyItem[]>(() =>
    propCustodyItems && propCustodyItems.length > 0 ? propCustodyItems : loadCustodyItems()
  )

  const [seenCustodyItems, setSeenCustodyItems] = useState(propCustodyItems)
  if (propCustodyItems !== seenCustodyItems) {
    setSeenCustodyItems(propCustodyItems)
    if (propCustodyItems && propCustodyItems.length > 0) setItems(propCustodyItems)
  }
  const [selectedWarehouseForPrint, setSelectedWarehouseForPrint] = useState<WarehouseDefinition>(WAREHOUSES[0])
  const [isPermitModalOpen, setIsPermitModalOpen] = useState(false)
  const [isSettlementModalOpen, setIsSettlementModalOpen] = useState(false)
  const [isInspectionModalOpen, setIsInspectionModalOpen] = useState(false)
  const [inventoryModalWarehouse, setInventoryModalWarehouse] = useState<WarehouseDefinition | null>(null)
  const [permitInitialItems, setPermitInitialItems] = useState<CustodyItem[]>([])
  const [permitTargetWarehouseId, setPermitTargetWarehouseId] = useState<string>('fci')

  // Statistics per warehouse
  const warehouseReports = useMemo(() => {
    return WAREHOUSES.map((wh) => {
      const whItems = items.filter((i) => i.warehouseId === wh.id)
      const stats = getWarehouseStats(whItems)
      return {
        warehouse: wh,
        items: whItems,
        stats,
      }
    })
  }, [items])

  // Filtered maintenance and damaged items
  const maintenanceItems = useMemo(() => {
    return items.filter((i) => i.condition === 'maintenance')
  }, [items])

  const damagedItems = useMemo(() => {
    return items.filter((i) => i.condition === 'damaged')
  }, [items])

  // Sync custody items with local events and cloud
  useEffect(() => {
    function handleSyncUpdate() {
      setItems(loadCustodyItems())
    }
    window.addEventListener('custody-changed', handleSyncUpdate)
    window.addEventListener('storage', handleSyncUpdate)

    let isMounted = true
    void fetchCustodyItemsFromCloud().then((cloudItems) => {
      if (!isMounted) return
      if (cloudItems && cloudItems.length > 0) {
        setItems(cloudItems)
      }
    })

    return () => {
      isMounted = false
      window.removeEventListener('custody-changed', handleSyncUpdate)
      window.removeEventListener('storage', handleSyncUpdate)
    }
  }, [])

  const selectedWhItems = useMemo(() => {
    return items.filter((i) => i.warehouseId === selectedWarehouseForPrint.id)
  }, [items, selectedWarehouseForPrint.id])

  const selectedWhStats = useMemo(() => {
    return getWarehouseStats(selectedWhItems)
  }, [selectedWhItems])

  const filteredWarehouseReports = useMemo(() => {
    if (!searchTerm.trim()) return warehouseReports
    const q = searchTerm.toLowerCase().trim()
    return warehouseReports.filter(
      (r) =>
        r.warehouse.name.toLowerCase().includes(q) ||
        r.warehouse.shortName.toLowerCase().includes(q) ||
        r.warehouse.building.toLowerCase().includes(q)
    )
  }, [warehouseReports, searchTerm])

  return (
    <section className="reports-module content-area">
      {/* Scope Switcher for Full Admins */}
      {scope === 'full' && (
        <div className="reports-scope-switcher no-print">
          <div className="reports-scope-switcher-info">
            <Sparkles size={18} className="text-accent" />
            <span>القسم المستهدف للتقارير الرسمية:</span>
          </div>
          <div className="reports-scope-switcher-tabs">
            <button
              type="button"
              className={`reports-scope-tab-btn ${reportsDepartment === 'warehouse' ? 'active' : ''}`}
              onClick={() => setReportsDepartment('warehouse')}
            >
              <Building2 size={16} /> تقارير وسجلات المخازن والعهدة (9 مخازن)
            </button>
            <button
              type="button"
              className={`reports-scope-tab-btn ${reportsDepartment === 'procurement' ? 'active' : ''}`}
              onClick={() => setReportsDepartment('procurement')}
            >
              <ShoppingCart size={16} /> تقارير ومستندات إدارة المشتريات والتوريدات
            </button>
          </div>
        </div>
      )}

      {reportsDepartment === 'procurement' ? (
        /* ══════════════════════════════════════════════════════════════════ */
        /*                  مركز تقارير إدارة المشتريات الرسمية             */
        /* ══════════════════════════════════════════════════════════════════ */
        <div className="procurement-reports-view">
          {/* 1. Header Card */}
          <div className="card-surface reports-header-card no-print">
            <div className="reports-header-layout">
              <div>
                <div className="reports-badge-pill">
                  <ShoppingCart size={15} />
                  <span>إدارة المشتريات والتوريدات • المركز الرسمي للتقارير</span>
                </div>
                <h2 className="reports-main-title">
                  تقارير ومستندات وفواتير المشتريات الرسمية
                </h2>
                <p className="reports-header-desc">
                  منصة مركزية لإصدار وتصدير تقارير فواتير الشراء، كشوف حسابات الموردين المعتمدين، تقارير عروض الأسعار التنافسية، وسجل عقود التوريد لجامعة الزقازيق الأهلية.
                </p>
              </div>

              <div className="reports-header-actions">
                <button
                  type="button"
                  className="primary-btn reports-primary-btn"
                  onClick={() => void exportProcurementInvoicesExcel()}
                  title="تصدير كشف شامل لجميع فواتير الشراء المسجلة Excel"
                >
                  <Download size={17} />
                  <span>تصدير فواتير الشراء (Excel)</span>
                </button>

                <button
                  type="button"
                  className="secondary-btn reports-secondary-btn"
                  onClick={() => void exportSuppliersStatementExcel()}
                  title="تصدير كشف حسابات ومستحقات الموردين Excel"
                >
                  <Building2 size={17} className="text-accent" />
                  <span>كشف الموردين والشركات</span>
                </button>

                <button
                  type="button"
                  className="secondary-btn reports-secondary-btn"
                  onClick={() => void safePrint()}
                  title="طباعة تقرير المشتريات الحالي"
                >
                  <Printer size={17} />
                  <span>طباعة تقرير المشتريات</span>
                </button>
              </div>
            </div>
          </div>

          {/* 2. 4 Procurement Report Category Cards */}
          <div className="reports-category-grid no-print">
            {/* Card 1: Purchases Invoices */}
            <div className="card-surface reports-cat-card">
              <div>
                <div className="reports-cat-icon accent">
                  <Receipt size={22} />
                </div>
                <h3 className="reports-cat-title">
                  سجل فواتير وتوريدات الشراء
                </h3>
                <p className="reports-cat-desc">
                  بيان رسمي بكافة فواتير الشراء والتوريد المسجلة ({purchaseMovements.length} فاتورة) بإجمالي إنفاق {formatCurrency(procurementStats.totalSpend, currency)}.
                </p>
              </div>
              <button
                type="button"
                className="secondary-btn reports-cat-btn"
                onClick={() => void exportProcurementInvoicesExcel()}
              >
                <Download size={15} /> تصدير فواتير الشراء (Excel)
              </button>
            </div>

            {/* Card 2: Suppliers Statement */}
            <div className="card-surface reports-cat-card">
              <div>
                <div className="reports-cat-icon teal">
                  <Building2 size={22} />
                </div>
                <h3 className="reports-cat-title">
                  كشف حسابات الموردين والشركات
                </h3>
                <p className="reports-cat-desc">
                  حصر شامل بجميع الموردين والشركات المعتمدة ({procurementStats.suppliersCount} مورد)، حجم التعامل المالي، وأرقام التواصل.
                </p>
              </div>
              <button
                type="button"
                className="secondary-btn reports-cat-btn"
                onClick={() => void exportSuppliersStatementExcel()}
              >
                <Download size={15} /> تصدير كشف الموردين (Excel)
              </button>
            </div>

            {/* Card 3: Quotes & Purchase Orders */}
            <div className="card-surface reports-cat-card">
              <div>
                <div className="reports-cat-icon indigo">
                  <FileSpreadsheet size={22} />
                </div>
                <h3 className="reports-cat-title">
                  تقرير عروض الأسعار والمنافسين
                </h3>
                <p className="reports-cat-desc">
                  مقارنة العروض المالية والفنية المقدمة من الموردين لاختيار العرض الأنسب وإصدار أوامر الشراء المعتمدة.
                </p>
              </div>
              <button
                type="button"
                className="secondary-btn reports-cat-btn"
                onClick={() => navigate('/purchases/quotes')}
              >
                <ExternalLink size={15} /> استعراض عروض الأسعار
              </button>
            </div>

            {/* Card 4: Contracts Report */}
            <div className="card-surface reports-cat-card">
              <div>
                <div className="reports-cat-icon amber">
                  <FileText size={22} />
                </div>
                <h3 className="reports-cat-title">
                  سجل عقود التوريد السارية
                </h3>
                <p className="reports-cat-desc">
                  متابعة العقود المبرمة مع الموردين، مواعيد التجديد، نسب التنفيذ، وشروط الضمان والدفعات المستحقة.
                </p>
              </div>
              <button
                type="button"
                className="secondary-btn reports-cat-btn"
                onClick={() => navigate('/purchases/contracts')}
              >
                <ExternalLink size={15} /> استعراض عقود الموردين
              </button>
            </div>
          </div>

          {/* 3. Detailed Procurement Invoices Table */}
          <div className="card-surface table-card reports-purchases-table-card no-print">
            <div className="reports-wh-head">
              <div>
                <h3 className="reports-wh-title">
                  بيان حركات وتوريدات فواتير الشراء الرسمية ({filteredPurchases.length} فاتورة)
                </h3>
                <span className="reports-wh-subtitle">
                  كشف تدقيق تفصيلي لجميع فواتير المشتريات الصادرة من الموردين المعتمدين لجامعة الزقازيق الأهلية
                </span>
              </div>

              <div className="reports-wh-search-wrap">
                <div className="toolbar-search">
                  <Search size={15} />
                  <input
                    type="search"
                    placeholder="ابحث برقم الفاتورة، المورد، أو الصنف..."
                    aria-label="ابحث في فواتير التوريدات والمشتريات"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="movement-table-wrap purchases-table-wrap">
              <table className="purchases-reports-table">
                <thead>
                  <tr>
                    <th style={{ width: '56px', textAlign: 'center' }}>م</th>
                    <th style={{ width: '130px', textAlign: 'center' }}>تاريخ التوريد</th>
                    <th style={{ width: '180px', textAlign: 'center' }}>رقم الفاتورة</th>
                    <th style={{ width: '200px' }}>المورد / الشركة</th>
                    <th style={{ minWidth: '260px' }}>الصنف المورد</th>
                    <th style={{ width: '110px', textAlign: 'center' }}>الكمية الواردة</th>
                    <th style={{ width: '130px', textAlign: 'left' }}>سعر الوحدة</th>
                    <th style={{ width: '150px', textAlign: 'left' }}>القيمة الإجمالية</th>
                    <th style={{ width: '160px' }}>ملاحظات</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPurchases.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="table-empty">
                        لا توجد فواتير شراء مطابقة لبيانات البحث.
                      </td>
                    </tr>
                  ) : (
                    filteredPurchases.map((m, idx) => {
                      const qty = Number(m.qin) || 0
                      const price = Number(m.price) || 0
                      const total = qty * price
                      return (
                        <tr key={m.id || idx}>
                          <td style={{ textAlign: 'center' }}>
                            <span className="purchases-serial-pill font-mono">{idx + 1}</span>
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <span className="purchases-date-badge font-mono" dir="ltr">{m.date || '—'}</span>
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <span className="purchases-inv-badge font-mono" dir="ltr">{m.inv || '—'}</span>
                          </td>
                          <td>
                            <strong className="purchases-supplier-col">{m.from || 'مورد عام'}</strong>
                          </td>
                          <td>
                            <div className="purchases-item-name font-semibold text-ink" title={m.item}>
                              {m.item}
                            </div>
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <span className="qty-in-tag" dir="ltr">+{qty.toLocaleString('en-US')}</span>
                          </td>
                          <td style={{ textAlign: 'left' }}>
                            <span className="font-mono text-ink font-semibold" dir="ltr">
                              {formatCurrency(price, currency)}
                            </span>
                          </td>
                          <td style={{ textAlign: 'left' }}>
                            <strong className="table-value-cell font-mono text-accent" dir="ltr">
                              {formatCurrency(total, currency)}
                            </strong>
                          </td>
                          <td>
                            <span className="cell-sub" title={m.notes || ''}>
                              {m.notes || '—'}
                            </span>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Procurement Summary Strip */}
            <div className="procurement-summary-strip">
              <div className="procurement-summary-metrics">
                <div className="procurement-metric-box">
                  <span className="procurement-metric-label">إجمالي الإنفاق على المشتريات:</span>
                  <strong className="procurement-metric-val">{formatCurrency(procurementStats.totalSpend, currency)}</strong>
                </div>
                <div className="procurement-metric-divider" />
                <div className="procurement-metric-box">
                  <span className="procurement-metric-label">عدد فواتير الشراء:</span>
                  <strong className="procurement-metric-val">{procurementStats.count} فاتورة</strong>
                </div>
                <div className="procurement-metric-divider" />
                <div className="procurement-metric-box">
                  <span className="procurement-metric-label">الموردون المعتمدون:</span>
                  <strong className="procurement-metric-val">{procurementStats.suppliersCount} مورد</strong>
                </div>
                <div className="procurement-metric-divider" />
                <div className="procurement-metric-box">
                  <span className="procurement-metric-label">متوسط قيمة الفاتورة:</span>
                  <strong className="procurement-metric-val accent">{formatCurrency(procurementStats.avgInvoice, currency)}</strong>
                </div>
              </div>

              <button
                type="button"
                className="secondary-btn btn-sm"
                onClick={() => void exportProcurementInvoicesExcel()}
              >
                <Download size={14} /> تصدير Excel
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* ══════════════════════════════════════════════════════════════════ */
        /*                  مركز تقارير وسجلات المخازن والعهدة الحكومية       */
        /* ══════════════════════════════════════════════════════════════════ */
        <div className="warehouse-reports-view">
      {/* 1. Header Card */}
      <div className="card-surface reports-header-card no-print">
        <div className="reports-header-layout">
          <div>
            <div className="reports-badge-pill">
              <FileSpreadsheet size={15} />
              <span>المركز الموحد للتقارير والمستندات الرسمية</span>
            </div>
            <h2 className="reports-main-title">
              تقارير وأذون وسجلات المخازن الحكومية
            </h2>
            <p className="reports-header-desc">
              منصة مركزية لإصدار أذون الصرف الرسمية المعتمدة، طباعة محاضر الجرد السنوية لكافة كليات المؤسسة، وتصدير الدفاتر الإلكترونية (Excel) المطابقة للوائح والقوانين المخزنية.
            </p>
          </div>

          <div className="reports-header-actions">
            <button
              type="button"
              className="primary-btn reports-primary-btn"
              onClick={() => setIsSettlementModalOpen(true)}
              id="btn-reports-settlement-modal"
              title="فتح محضر التسوية الجردية والمطابقة الفعلية للمخزون"
            >
              <Calculator size={17} />
              <span>محضر التسوية والمطابقة الجردية</span>
            </button>

            <button
              type="button"
              className="secondary-btn reports-secondary-btn"
              onClick={() => setIsInspectionModalOpen(true)}
              id="btn-reports-inspection-modal"
              title="فتح محضر الفحص والاستلام الفني للواردات"
            >
              <ClipboardCheck size={17} className="text-accent" />
              <span>محضر الفحص والاستلام</span>
            </button>

            <button
              type="button"
              className="secondary-btn reports-secondary-btn"
              onClick={() => {
                setPermitInitialItems([])
                setIsPermitModalOpen(true)
              }}
              id="btn-reports-new-permit"
            >
              <FileCheck2 size={17} />
              <span>إصدار إذن صرف رسمي</span>
            </button>

            <button
              type="button"
              className="secondary-btn reports-secondary-btn"
              onClick={() => void exportComprehensiveCustodyWorkbook(items, currency, settings.organization)}
              id="btn-reports-master-excel"
              title="تحميل ملف Excel موحد شامل يحتوي على كشوف كافة الكليات الـ 8"
            >
              <Building2 size={17} className="text-accent" />
              <span>سجل الجرد الموحد (Excel)</span>
            </button>
          </div>
        </div>
      </div>

      {/* 2. Primary 4 Report Category Cards */}
      <div className="reports-category-grid no-print">
        {/* Card 1: Official Permit */}
        <div className="card-surface reports-cat-card">
          <div>
            <div className="reports-cat-icon accent">
              <FileCheck2 size={22} />
            </div>
            <h3 className="reports-cat-title">
              أذون الصرف ومحاضر الاستلام
            </h3>
            <p className="reports-cat-desc">
              نماذج صرف وإضافة رسمية معتمدة بالترويسة الحكومية، إقرار الاستلام، والتوقيعات الأربعة وخاتم شعار الجمهورية.
            </p>
          </div>
          <button
            type="button"
            className="secondary-btn reports-cat-btn"
            onClick={() => {
              setPermitInitialItems([])
              setIsPermitModalOpen(true)
            }}
          >
            <Printer size={15} /> فتح نموذج إذن الصرف
          </button>
        </div>

        {/* Card 2: Master Comprehensive Excel */}
        <div className="card-surface reports-cat-card">
          <div>
            <div className="reports-cat-icon teal">
              <Building2 size={22} />
            </div>
            <h3 className="reports-cat-title">
              سجل الجرد الموحد (8 كليات)
            </h3>
            <p className="reports-cat-desc">
              دفتر إلكتروني رسمي متعدد الصفحات (Multi-sheet Excel Workbook) لكافة المخازن مع أسعار الوحدات والإجماليات العامة.
            </p>
          </div>
          <button
            type="button"
            className="secondary-btn reports-cat-btn"
            onClick={() => void exportComprehensiveCustodyWorkbook(items, currency, settings.organization)}
          >
            <Download size={15} /> تحميل السجل الموحد (Excel)
          </button>
        </div>

        {/* Card 3: Movements Ledger */}
        <div className="card-surface reports-cat-card">
          <div>
            <div className="reports-cat-icon indigo">
              <ClipboardList size={22} />
            </div>
            <h3 className="reports-cat-title">
              تقرير حركة المخزن العام
            </h3>
            <p className="reports-cat-desc">
              بيان كامل بحركات الوارد والمنصرف المالي والكمي ({movements.length} حركة)، الفواتير، الموردين، وأرصدة الصرف المتبقية.
            </p>
          </div>
          <button
            type="button"
            className="secondary-btn reports-cat-btn"
            onClick={() => {
              if (onExportMovements) onExportMovements()
              else navigate('/movements')
            }}
          >
            <FileSpreadsheet size={15} /> تصدير سجل الحركات (Excel)
          </button>
        </div>

        {/* Card 4: Quality & Audit Report */}
        <div className="card-surface reports-cat-card">
          <div>
            <div className="reports-cat-icon amber">
              <ShieldCheck size={22} />
            </div>
            <h3 className="reports-cat-title">
              تقرير تدقيق وجودة البيانات
            </h3>
            <p className="reports-cat-desc">
              مطابقة القيود المخزنية، فحص التواريخ والأسعار غير المنطقية، واكتشاف تجاوزات الصرف آلياً.
            </p>
          </div>
          <button
            type="button"
            className="secondary-btn reports-cat-btn"
            onClick={() => navigate('/quality')}
          >
            <ShieldCheck size={15} /> فتح تقرير الجودة
          </button>
        </div>
      </div>

      {/* 3. Certified Inventory Reports per College (8 Warehouses Grid) */}
      <div className="card-surface reports-wh-section no-print">
        <div className="reports-wh-head">
          <div>
            <h3 className="reports-wh-title">
              كشوف الجرد المعتمدة لمخازن ومستودعات المؤسسة (9 مخازن)
            </h3>
            <span className="reports-wh-subtitle">
              إمكانية طباعة محضر جرد رسمي معتمد أو تصدير كشف Excel مخصص لكل كلية على حدة
            </span>
          </div>

          <div className="reports-wh-search-wrap">
            <div className="toolbar-search">
              <Search size={15} />
              <input
                type="search"
                placeholder="ابحث عن كلية أو مبنى..."
                aria-label="ابحث عن كلية أو مبنى"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="reports-wh-grid">
          {filteredWarehouseReports.map(({ warehouse, items: whItems, stats }) => (
            <div
              key={warehouse.id}
              className="reports-wh-card"
            >
              <div>
                <div className="reports-wh-card-top">
                  <div className="flex items-center gap-2">
                    <div className="reports-wh-icon-box">
                      <Warehouse size={17} />
                    </div>
                    <div>
                      <h4 className="reports-wh-name">
                        {warehouse.name}
                      </h4>
                      <small className="reports-wh-building">{warehouse.building}</small>
                    </div>
                  </div>

                  <span
                    className={`reports-readiness-badge ${stats.healthyRatio >= 85 ? 'ok' : 'warn'}`}
                  >
                    جاهزية {stats.healthyRatio}%
                  </span>
                </div>

                {/* Warehouse metrics */}
                <div className="reports-wh-metrics">
                  <div>
                    <div className="reports-metric-label">عدد الأصناف</div>
                    <strong className="reports-metric-val">{whItems.length}</strong>
                  </div>
                  <div>
                    <div className="reports-metric-label">إجمالي الوحدات</div>
                    <strong className="reports-metric-val">{stats.totalUnits}</strong>
                  </div>
                  <div>
                    <div className="reports-metric-label">القيمة الدفترية</div>
                    <strong className="reports-metric-val accent">{formatCurrency(stats.totalValue, currency)}</strong>
                  </div>
                </div>
              </div>

              {/* Action buttons */}
              <div className="reports-wh-actions">
                <button
                  type="button"
                  className="secondary-btn reports-wh-btn-main"
                  onClick={() => {
                    setSelectedWarehouseForPrint(warehouse)
                    setInventoryModalWarehouse(warehouse)
                  }}
                  title={`معاينة وطباعة محضر الجرد الرسمي A4 لكشف ${warehouse.name}`}
                  aria-label={`محضر الجرد (A4): معاينة وطباعة كشف ${warehouse.name}`}
                >
                  <Printer size={13} /> محضر الجرد (A4)
                </button>

                <button
                  type="button"
                  className="secondary-btn reports-wh-btn-main"
                  onClick={() => void exportCustodyToExcel(warehouse.name, whItems, currency)}
                  title={`تصدير كشف Excel بالبنود والإجماليات لـ ${warehouse.name}`}
                  aria-label={`تصدير Excel: كشف ${warehouse.name}`}
                >
                  <FileSpreadsheet size={13} /> تصدير Excel
                </button>

                <button
                  type="button"
                  className="secondary-btn reports-wh-btn-icon"
                  onClick={() => {
                    setPermitInitialItems([])
                    setPermitTargetWarehouseId(warehouse.id)
                    setIsPermitModalOpen(true)
                  }}
                  title="إصدار إذن صرف لهذه الكلية"
                  aria-label={`إصدار إذن صرف لـ ${warehouse.name}`}
                >
                  <FileCheck2 size={13} /> إذن صرف
                </button>

                <button
                  type="button"
                  className="secondary-btn reports-wh-btn-icon"
                  onClick={() => navigate(`/custody?warehouse=${warehouse.id}`)}
                  title="فتح سجل وإدارة عهدة هذه الكلية"
                  aria-label={`فتح سجل عهدة ${warehouse.name}`}
                >
                  <ExternalLink size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 4. Technical Condition & Maintenance Reports */}
      <div className="reports-tech-grid no-print">
        {/* Maintenance Items Card */}
        <div className="card-surface reports-tech-card">
          <div className="reports-tech-head">
            <div className="flex items-center gap-2">
              <div className="reports-tech-icon warn">
                <Wrench size={16} />
              </div>
              <div>
                <h4 className="reports-tech-title">
                  كشف الأصول التي تحتاج صيانة عاجلة
                </h4>
                <small className="reports-tech-sub">{maintenanceItems.length} أصل مسجل بحالة صيانة</small>
              </div>
            </div>

            {maintenanceItems.length > 0 && (
              <button
                type="button"
                className="secondary-btn reports-tech-btn"
                onClick={() => void exportCustodyToExcel('أصول_تحت_الصيانة', maintenanceItems, currency)}
              >
                <Download size={13} /> تصدير Excel
              </button>
            )}
          </div>

          {maintenanceItems.length === 0 ? (
            <div className="reports-empty-box">
              <CheckCircle2 size={24} className="reports-empty-icon" />
              لا توجد أصول مسجلة بحالة صيانة حالياً — كافة الأصول تعمل بكفاءة.
            </div>
          ) : (
            <div className="reports-tech-table-wrap">
              <table className="reports-tech-table">
                <thead>
                  <tr>
                    <th>كود العهدة</th>
                    <th>الصنف</th>
                    <th>المخزن / الكلية</th>
                    <th>الكمية</th>
                    <th>القيمة</th>
                  </tr>
                </thead>
                <tbody>
                  {maintenanceItems.slice(0, 6).map((item) => {
                    const wh = WAREHOUSES.find((w) => w.id === item.warehouseId)
                    return (
                      <tr key={item.id}>
                        <td><code>{item.code}</code></td>
                        <td className="font-semibold">{item.name}</td>
                        <td>{wh?.shortName || item.warehouseId}</td>
                        <td>{item.quantity} {item.unit}</td>
                        <td className="text-accent font-semibold">{formatCurrency(item.value, currency)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Damaged & Scrap Items Card */}
        <div className="card-surface reports-tech-card">
          <div className="reports-tech-head">
            <div className="flex items-center gap-2">
              <div className="reports-tech-icon bad">
                <AlertTriangle size={16} />
              </div>
              <div>
                <h4 className="reports-tech-title">
                  كشف الأصول التالفة والمعدة للتكهين
                </h4>
                <small className="reports-tech-sub">{damagedItems.length} أصل بحالة تالفة / كهنة</small>
              </div>
            </div>

            {damagedItems.length > 0 && (
              <button
                type="button"
                className="secondary-btn reports-tech-btn"
                onClick={() => void exportCustodyToExcel('أصول_كهنة_وتالفة', damagedItems, currency)}
              >
                <Download size={13} /> تصدير Excel
              </button>
            )}
          </div>

          {damagedItems.length === 0 ? (
            <div className="reports-empty-box">
              <CheckCircle2 size={24} className="reports-empty-icon" />
              لا توجد أصناف كهنة أو تالفة مسجلة في السجلات.
            </div>
          ) : (
            <div className="reports-tech-table-wrap">
              <table className="reports-tech-table">
                <thead>
                  <tr>
                    <th>كود العهدة</th>
                    <th>الصنف</th>
                    <th>المخزن / الكلية</th>
                    <th>الكمية</th>
                    <th>القيمة</th>
                  </tr>
                </thead>
                <tbody>
                  {damagedItems.slice(0, 6).map((item) => {
                    const wh = WAREHOUSES.find((w) => w.id === item.warehouseId)
                    return (
                      <tr key={item.id}>
                        <td><code>{item.code}</code></td>
                        <td className="font-semibold">{item.name}</td>
                        <td>{wh?.shortName || item.warehouseId}</td>
                        <td>{item.quantity} {item.unit}</td>
                        <td className="text-bad font-semibold">{formatCurrency(item.value, currency)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* 5. Modals Overlays (Opened as Windows on Top of Current Page) */}
      <AnimatePresence>
        {isPermitModalOpen && (
          <OfficialDisbursementPermitModal
            initialItems={permitInitialItems}
            allWarehouseItems={items}
            settings={settings}
            defaultWarehouseId={permitTargetWarehouseId}
            onClose={() => setIsPermitModalOpen(false)}
          />
        )}

        {isSettlementModalOpen && (
          <InventorySettlementModal
            allItems={items}
            settings={settings}
            currency={currency}
            defaultWarehouseId="main"
            onClose={() => setIsSettlementModalOpen(false)}
          />
        )}

        {isInspectionModalOpen && (
          <TechnicalInspectionModal
            settings={settings}
            currency={currency}
            onClose={() => setIsInspectionModalOpen(false)}
          />
        )}

        {inventoryModalWarehouse && (
          <OfficialInventoryReportModal
            warehouse={inventoryModalWarehouse}
            items={items}
            settings={settings}
            currency={currency}
            onClose={() => setInventoryModalWarehouse(null)}
          />
        )}
      </AnimatePresence>

      {/* 6. Official Printable Inventory Sheet (A4 Portrait Template for Direct Printing) */}
      <div className="official-custody-print-document" aria-hidden="true" style={{ display: 'none' }}>
        {(settings.logoDataUrl || settings.logoUrl) && (
          <div className="print-watermark" aria-hidden="true">
            <img src={settings.logoDataUrl || settings.logoUrl} alt="" />
          </div>
        )}
        <header className="print-letterhead">
          <div className="print-header-col print-header-right">
            <div className="print-gov-heading">جمهورية مصر العربية</div>
            <div className="print-org-name">{settings.organization || 'المؤسسة التعليمية'}</div>
            <div className="print-dept-name">{settings.department || 'إدارة المخازن المركزية'}</div>
            <div className="print-subdept-name">قسم مراقبة وتوثيق العهد والأصول المستديمة</div>
          </div>

          <div className="print-header-col print-header-center">
            {settings.logoDataUrl || settings.logoUrl ? (
              <img
                src={settings.logoDataUrl || settings.logoUrl}
                alt={settings.organization || 'شعار المؤسسة'}
                className="print-official-logo"
              />
            ) : (
              <div className="print-logo-emblem">شعار المؤسسة</div>
            )}
            <div className="print-doc-classification">كشف جرد رسمي معتمد</div>
          </div>

          <div className="print-header-col print-header-left">
            <div className="print-meta-field">
              <span className="print-meta-label">الجهة / الكلية:</span>
              <strong className="print-meta-val">{selectedWarehouseForPrint.name}</strong>
            </div>
            <div className="print-meta-field">
              <span className="print-meta-label">المبنى / الموقع:</span>
              <span className="print-meta-val">{selectedWarehouseForPrint.building}</span>
            </div>
            <div className="print-meta-field">
              <span className="print-meta-label">تاريخ الجرد:</span>
              <span className="print-meta-val">{getCairoDateString()}</span>
            </div>
            <div className="print-meta-field">
              <span className="print-meta-label">الرقم المرجعي:</span>
              <span className="print-meta-val font-mono">INV-{selectedWarehouseForPrint.id.toUpperCase()}-2026</span>
            </div>
          </div>
        </header>

        <div className="print-doc-title-banner">
          <h2 className="print-main-title">محضر جرد وإثبات العهدة والأصول المستديمة</h2>
          <div className="print-sub-title">
            طبقاً للائحة المخازن والمشتريات الحكومية وقواعد حصر وتدقيق الأصول التخصصية
          </div>
        </div>

        <div className="print-summary-strip">
          <div className="print-summary-cell">
            <span className="print-summary-label">إجمالي بنود العهدة:</span>
            <span className="print-summary-val">{selectedWhItems.length} صنف</span>
          </div>
          <div className="print-summary-cell">
            <span className="print-summary-label">إجمالي الوحدات والأجهزة:</span>
            <span className="print-summary-val">{selectedWhStats.totalUnits} جهاز / وحدة</span>
          </div>
          <div className="print-summary-cell">
            <span className="print-summary-label">إجمالي القيمة الدفترية:</span>
            <span className="print-summary-val">{formatCurrency(selectedWhStats.totalValue, currency)}</span>
          </div>
          <div className="print-summary-cell">
            <span className="print-summary-label">نسبة الجاهزية الفنية:</span>
            <span className="print-summary-val">{selectedWhStats.healthyRatio}% صالحة للتشغيل</span>
          </div>
        </div>

        {/* Printable Official Inventory Table (7 Columns Unified Layout) */}
        <table className="print-official-table">
          <thead>
            <tr>
              <th className="col-w-4 text-center">م</th>
              <th className="col-w-14">كود العهدة</th>
              <th className="col-w-32">اسم الصنف والمواصفات</th>
              <th className="col-w-20">أمين العهدة / المكان</th>
              <th className="col-w-10 text-center">الكمية</th>
              <th className="col-w-10 text-center">القيمة الدفترية</th>
              <th className="col-w-10 text-center">الحالة الفنية</th>
            </tr>
          </thead>
          <tbody>
            {selectedWhItems.length === 0 ? (
              <tr>
                <td colSpan={7} className="print-empty-row">
                  لا توجد بنود عهدة مسجلة في هذا المخزن حالياً.
                </td>
              </tr>
            ) : (
              selectedWhItems.map((item, index) => (
                <tr key={item.id}>
                  <td className="text-center">{index + 1}</td>
                  <td className="print-code-cell font-mono font-bold">{item.code}</td>
                  <td>
                    <div className="print-item-name font-bold">{item.name}</div>
                    {item.serialNumber && (
                      <div className="print-item-serial">سيريال: {item.serialNumber}</div>
                    )}
                    {item.notes && <div className="print-item-notes">{item.notes}</div>}
                  </td>
                  <td>
                    <div className="print-custodian-name font-semibold">{item.custodian}</div>
                    <div className="print-location-sub">{item.roomLocation}</div>
                  </td>
                  <td className="text-center font-bold">
                    <strong>{item.quantity}</strong> {item.unit}
                  </td>
                  <td className="text-center font-mono font-semibold">
                    {formatCurrency(item.value, currency)}
                  </td>
                  <td className="text-center">
                    <span className={`print-condition-badge print-cond-${item.condition}`}>
                      {item.condition === 'excellent' && 'ممتازة'}
                      {item.condition === 'good' && 'جيدة'}
                      {item.condition === 'maintenance' && 'صيانة'}
                      {item.condition === 'damaged' && 'كهنة وتالف'}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        {/* Official Signatures & Approvals (Image 3: 4-box layout) */}
        <div className="print-signatures-section">
          <div className="print-signatures-notice">
            * يُقر الموقعون أدناه بصحة البيانات والمطابقة الفعلية لجرد العهدة والأصول على الطبيعة وفقاً للوائح والقوانين المخزنية.
          </div>
          <div className="print-signatures-grid">
            <div className="print-signature-box">
              <div className="print-sig-role">أمين العهدة المسؤول</div>
              <div className="print-sig-field">الاسم: .......................................</div>
              <div className="print-sig-field">التوقيع: ...................................</div>
            </div>

            <div className="print-signature-box">
              <div className="print-sig-role">عضو لجنة الجرد والفحص</div>
              <div className="print-sig-field">الاسم: .......................................</div>
              <div className="print-sig-field">التوقيع: ...................................</div>
            </div>

            <div className="print-signature-box">
              <div className="print-sig-role">مدير إدارة المخازن</div>
              <div className="print-sig-field">الاسم: .......................................</div>
              <div className="print-sig-field">التوقيع: ...................................</div>
            </div>

            <div className="print-signature-box print-approval-box">
              <div className="print-sig-role">يعتمد: رئيس الجهة</div>
              <div className="print-sig-field">الاعتماد: ...................................</div>
              <div className="print-seal-area">
                <span className="print-seal-hint">(خاتم شعار المؤسسة)</span>
              </div>
            </div>
          </div>
        </div>

        <footer className="print-document-footer">
          <span>طُبع هذا المحضر آلياً عبر منظومة إدارة المخازن والعهدة — مستند رسمي صالح للتدقيق المالي والمخزني</span>
          <span>مستند رسمي معتمد</span>
        </footer>
      </div>
        </div>
      )}
    </section>
  )
}
