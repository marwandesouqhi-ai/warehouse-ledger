import { useMemo } from 'react'
import { LayoutGrid } from 'lucide-react'
import { Link } from 'react-router-dom'
import { buildAppCards } from '../modules/apps'
import { useModuleStates } from '../modules/moduleStore'

type Props = { session: Parameters<typeof buildAppCards>[0] }

export default function AppsPage({ session }: Props) {
  const states = useModuleStates()
  const cards = useMemo(() => buildAppCards(session, states), [session, states])

  return (
    <section className="page-stack">
      <header className="page-intro">
        <div className="page-intro-icon">
          <LayoutGrid size={22} />
        </div>
        <div>
          <p className="eyebrow">التطبيقات</p>
          <h2>أجزاء النظام المتاحة لك</h2>
          <p>اختر التطبيق للانتقال إلى شاشاته مباشرة.</p>
        </div>
      </header>

      {cards.length === 0 ? (
        <div className="card-surface apps-empty">لا توجد تطبيقات متاحة لحسابك حاليًا.</div>
      ) : (
        <ul className="apps-grid">
          {cards.map((card) => {
            const Icon = card.icon
            return (
              <li key={card.id} className={`apps-card card-surface${card.entry ? '' : ' is-disabled'}`}>
                <div className="apps-card-head">
                  <span className="apps-card-icon" aria-hidden="true">
                    <Icon size={22} />
                  </span>
                  <div>
                    <h3>{card.name}</h3>
                    <p>{card.description}</p>
                  </div>
                </div>

                {card.entry ? (
                  <>
                    <ul className="apps-card-links">
                      {card.links.map((link) => {
                        const LinkIcon = link.icon
                        return (
                          <li key={link.to}>
                            <Link to={link.to}>
                              <LinkIcon size={15} aria-hidden="true" />
                              <span>{link.label}</span>
                            </Link>
                          </li>
                        )
                      })}
                    </ul>
                    <Link className="primary-btn apps-card-open" to={card.entry}>
                      فتح التطبيق
                    </Link>
                  </>
                ) : (
                  <div className="apps-card-off">
                    <span className="apps-card-badge">موقوف</span>
                    <Link className="secondary-btn" to="/settings">
                      تفعيله من الإعدادات
                    </Link>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
