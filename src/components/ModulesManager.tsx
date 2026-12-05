import { useState } from 'react'
import { logAuditEvent } from '../lib/auditLogger'
import { MODULE_MANIFESTS } from '../modules/manifests'
import { toggleModule, useModuleStates } from '../modules/moduleStore'
import { validateToggle } from '../modules/state'
import type { ModuleId } from '../modules/types'

type ActorSession = { user?: { id: string; email?: string } | null } | null | undefined

export function ModulesManager({ session }: { session: ActorSession }) {
  const states = useModuleStates()
  const [busy, setBusy] = useState<ModuleId | null>(null)
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)

  async function onToggle(id: ModuleId, name: string, next: boolean) {
    setBusy(id)
    setMessage(null)
    const result = await toggleModule(id, next)
    setBusy(null)
    if (!result.ok) {
      setMessage({ kind: 'error', text: result.error })
      return
    }
    setMessage({ kind: 'success', text: next ? `تم تفعيل «${name}».` : `تم تعطيل «${name}».` })
    void logAuditEvent({
      action: next ? `تفعيل موديول ${name}` : `تعطيل موديول ${name}`,
      entity_type: 'app_module',
      entity_id: id,
      event_type: 'module_toggled',
      severity: 'warning',
      details: { module: id, enabled: next },
      user: session?.user ? { id: session.user.id, email: session.user.email } : null,
    })
  }

  return (
    <section className="card-surface settings-section modules-settings-section">
      <div className="section-head">
        <div>
          <h3>الموديولات</h3>
          <span>تفعيل أو إيقاف أجزاء النظام. الموديول الموقوف يختفي من القوائم ولا يمكن فتح صفحاته.</span>
        </div>
      </div>

      {message && (
        <div className={`inline-message ${message.kind === 'success' ? 'success' : 'error'} font-sm mb-3`} role="status">
          {message.text}
        </div>
      )}

      <ul className="modules-list" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
        {[...MODULE_MANIFESTS].sort((a, b) => a.order - b.order).map((m) => {
          const enabled = states[m.id]
          const check = validateToggle(states, m.id, !enabled)
          const Icon = m.icon
          return (
            <li key={m.id} className="flex items-center justify-between gap-3" style={{ padding: '8px 4px' }}>
              <div className="flex items-center gap-3" style={{ minWidth: 0 }}>
                <Icon size={20} aria-hidden="true" />
                <div style={{ minWidth: 0 }}>
                  <strong className="font-sm text-ink">{m.name}</strong>
                  {m.core && <span className="font-xs text-muted"> · أساسي</span>}
                  <div className="font-xs text-muted">{m.description}</div>
                  {!check.ok && !m.core && <div className="font-xs text-muted">{check.reason}</div>}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                aria-label={`${enabled ? 'تعطيل' : 'تفعيل'} ${m.name}`}
                className={enabled ? 'primary-btn' : 'secondary-btn'}
                disabled={busy !== null || !check.ok}
                title={check.ok ? undefined : check.reason}
                onClick={() => void onToggle(m.id, m.name, !enabled)}
              >
                {enabled ? 'مفعّل' : 'موقوف'}
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
