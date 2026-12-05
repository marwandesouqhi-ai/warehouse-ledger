import { Boxes } from 'lucide-react'
import { NavLink } from 'react-router-dom'

export function ModuleDisabledScreen({ moduleName }: { moduleName: string }) {
  return (
    <section className="page-stack">
      <header className="page-intro">
        <div className="page-intro-icon">
          <Boxes size={22} />
        </div>
        <div>
          <p className="eyebrow">موديول غير مفعّل</p>
          <h2>{moduleName}</h2>
          <p>هذا الموديول موقوف حاليًا من إعدادات النظام.</p>
        </div>
      </header>

      <div className="card-surface restricted-screen-card">
        <div className="modal-title-icon restricted-icon-box">
          <Boxes size={32} />
        </div>
        <h3 className="text-lg mb-2">«{moduleName}» غير متاح الآن</h3>
        <p className="text-muted font-sm leading-normal mb-4">
          يمكن لمدير النظام إعادة تفعيله من الإعدادات ← الموديولات.
        </p>
        <NavLink to="/" className="primary-btn inline-flex items-center gap-1">
          العودة إلى لوحة التحكم الرئيسية
        </NavLink>
      </div>
    </section>
  )
}
