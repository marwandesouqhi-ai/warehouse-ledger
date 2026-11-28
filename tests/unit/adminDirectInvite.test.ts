import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

function transpileEdgeHandler(file: string, options: {
  user?: any
  rowsByTable?: Record<string, any[]>
  rpcImpl?: (fn: string, args: unknown) => Promise<{ data: any; error: any }>
  generateLinkImpl?: (args: any) => Promise<{ data: any; error: any }>
  updateUserByIdImpl?: (id: string, attrs: any) => Promise<{ data: any; error: any }>
  sendMailImpl?: (opts: any) => Promise<any>
  envOverrides?: Record<string, string | undefined>
}) {
  let handler!: (request: Request) => Promise<Response>
  const calls: Array<{ kind: string; payload: unknown }> = []

  const makeBuilder = (table: string) => {
    const filters: Array<{ op: string; col: string; val: unknown }> = []
    let insertPayload: any = null
    let upsertPayload: any = null
    let updatePayload: any = null

    const runQuery = () => {
      const sourceRows = options.rowsByTable?.[table] ?? []
      return sourceRows.filter((row) =>
        filters.every((f) => {
          const v = row[f.col]
          if (f.op === 'eq') return v === f.val
          if (f.op === 'neq') return v !== f.val
          if (f.op === 'ilike') return String(v ?? '').toLowerCase() === String(f.val ?? '').toLowerCase()
          return true
        }),
      )
    }

    const builder: any = {
      select: () => builder,
      eq: (col: string, val: unknown) => { filters.push({ op: 'eq', col, val }); return builder },
      neq: (col: string, val: unknown) => { filters.push({ op: 'neq', col, val }); return builder },
      ilike: (col: string, val: unknown) => { filters.push({ op: 'ilike', col, val }); return builder },
      order: () => builder,
      limit: () => builder,
      insert: (payload: unknown) => {
        insertPayload = payload
        calls.push({ kind: `insert:${table}`, payload })
        return builder
      },
      upsert: (payload: unknown) => {
        upsertPayload = payload
        calls.push({ kind: `upsert:${table}`, payload })
        return builder
      },
      update: (payload: unknown) => {
        updatePayload = payload
        calls.push({ kind: `update:${table}`, payload })
        return builder
      },
      delete: () => {
        calls.push({ kind: `delete:${table}`, payload: filters })
        return builder
      },
      maybeSingle: async () => {
        const matched = runQuery()
        if (upsertPayload) return { data: upsertPayload, error: null }
        if (insertPayload) return { data: insertPayload, error: null }
        if (updatePayload) return { data: matched[0] ? { ...matched[0], ...updatePayload } : null, error: null }
        return { data: matched[0] ?? null, error: null }
      },
      then: (resolve: (value: { data: any; error: any }) => void) => {
        if (upsertPayload || insertPayload || updatePayload) {
          resolve({ data: [upsertPayload || insertPayload || updatePayload], error: null })
          return
        }
        resolve({ data: runQuery(), error: null })
      },
    }
    return builder
  }

  const client = {
    auth: {
      getUser: async () => ({ data: { user: options.user ?? null }, error: null }),
      admin: {
        listUsers: async () => ({ data: { users: [] }, error: null }),
        getUserById: async (id: string) => ({
          data: { user: options.user?.id === id ? options.user : { id, email: 'user@example.com', app_metadata: { status: 'pending_activation' } } },
          error: null,
        }),
        getUserByEmail: async () => ({ data: { user: null }, error: null }),
        generateLink: options.generateLinkImpl ?? (async (args: any) => {
          calls.push({ kind: 'generateLink', payload: args })
          return {
            data: {
              properties: { action_link: 'https://example.supabase.co/auth/v1/verify?token=fake-token&type=invite' },
              user: { id: 'new-auth-id', email: args.email, app_metadata: {} },
            },
            error: null,
          }
        }),
        updateUserById: options.updateUserByIdImpl ?? (async (id: string, attrs: any) => {
          calls.push({ kind: 'updateUserById', payload: { id, attrs } })
          return { data: { user: { id, ...attrs } }, error: null }
        }),
        deleteUser: async (id: string) => {
          calls.push({ kind: 'deleteUser', payload: id })
          return { data: {}, error: null }
        },
      },
    },
    from: (table: string) => makeBuilder(table),
    rpc: options.rpcImpl ?? (async (fn: string, args: unknown) => {
      calls.push({ kind: `rpc:${fn}`, payload: args })
      if (fn === 'generate_employee_code') return { data: 'WH-EMP-000099', error: null }
      if (fn === 'verify_auth_user_has_password') return { data: true, error: null }
      if (fn === 'complete_employee_activation') return { data: { success: true }, error: null }
      return { data: null, error: null }
    }),
  }

  const nodemailerMock = {
    createTransport: () => ({
      sendMail: options.sendMailImpl ?? (async (mailOpts: any) => {
        calls.push({ kind: 'sendMail', payload: mailOpts })
        return { messageId: 'msg-1' }
      }),
    }),
  }

  const envMap: Record<string, string | undefined> = {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-test',
    SUPABASE_ANON_KEY: 'anon-test',
    SMTP_USER: 'mailer@example.com',
    SMTP_PASS: 'app-password',
    TELEGRAM_WEBHOOK_SECRET: 'tg-secret',
    OTP_PEPPER: 'otp-pepper',
    TELEGRAM_BOT_TOKEN: 'tg-token',
    ...options.envOverrides,
  }

  const source = readFileSync(path.resolve(__dirname, `../../supabase/functions/${file}/index.ts`), 'utf8')
    .replace(/^import .*$/gm, '')
  const code = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText

  new Function('serve', 'createClient', 'nodemailer', 'Deno', code)(
    (fn: typeof handler) => { handler = fn },
    () => client,
    nodemailerMock,
    { env: { get: (name: string) => envMap[name] } },
  )

  return { handler, calls }
}

describe('System-Admin Direct Invite & Password-Only Activation', () => {
  it('blocks non-system_admin callers from invite_user and resend_user_invitation with 403', async () => {
    for (const role of ['admin', 'warehouse_admin', 'procurement_admin', 'warehouse_employee', 'viewer']) {
      const { handler, calls } = transpileEdgeHandler('admin-users', {
        user: { id: 'u-1', email: 'other@example.com', app_metadata: { role } },
      })
      for (const action of ['invite_user', 'resend_user_invitation']) {
        const res = await handler(new Request('https://edge.invalid', {
          method: 'POST',
          headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, email: 'new@example.com', role: 'warehouse_employee' }),
        }))
        expect(res.status).toBe(403)
      }
      expect(calls.some((c) => c.kind === 'generateLink')).toBe(false)
    }
  })

  it('invite_user rejects system_admin role and creates user + sends SMTP invite without exposing link', async () => {
    const sysAdmin = { id: 'admin-1', email: 'owner@example.com', app_metadata: { role: 'system_admin', system_admin: true } }

    const blockedRes = await transpileEdgeHandler('admin-users', { user: sysAdmin }).handler(
      new Request('https://edge.invalid', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'invite_user', email: 'new@example.com', displayName: 'Test', role: 'system_admin' }),
      }),
    )
    expect(blockedRes.status).toBe(400)

    const { handler, calls } = transpileEdgeHandler('admin-users', { user: sysAdmin, rowsByTable: { app_users: [] } })
    const res = await handler(new Request('https://edge.invalid', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'invite_user',
        email: 'NewUser@Example.com',
        displayName: 'أحمد محمد',
        role: 'warehouse_employee',
        department: 'المخازن',
        accessMatrix: { v: 1, pages: { custody: { view: true, create: true } } },
      }),
    }))

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(body.employeeId).toBe('WH-EMP-000099')
    expect(JSON.stringify(body)).not.toContain('verify?token=')
    expect(JSON.stringify(body)).not.toContain('action_link')

    const genCall = calls.find((c) => c.kind === 'generateLink')
    expect(genCall).toBeDefined()
    expect((genCall?.payload as { type?: string } | undefined)?.type).toBe('invite')

    const mailCall = calls.find((c) => c.kind === 'sendMail')
    expect(mailCall).toBeDefined()
    expect((mailCall?.payload as { to?: string } | undefined)?.to).toBe('newuser@example.com')

    const upsertCall = calls.find((c) => c.kind === 'upsert:app_users')
    const upsertPayload = upsertCall?.payload as { status?: string; access_matrix?: unknown } | undefined
    expect(upsertPayload?.status).toBe('pending_activation')
    expect(upsertPayload?.access_matrix).toMatchObject({ v: 1 })
  })

  it('static security: invite_user block uses invite links only and never calls listUsers', () => {
    const source = readFileSync(path.resolve(__dirname, '../../supabase/functions/admin-users/index.ts'), 'utf8')
    const start = source.indexOf('action === "invite_user"')
    const end = source.indexOf('action === "resend_user_invitation"')
    expect(start).toBeGreaterThan(-1)
    const block = source.slice(start, end)
    expect(block).not.toContain('listUsers')
    expect(block).toContain('type: "invite"')
    expect(block).not.toContain('type: "recovery"')
    expect(block).not.toContain('type: "magiclink"')
    expect(block).not.toMatch(/\bpassword\s*:/)
  })

  it('complete-activation activates pending user without requiring username in body and enforces single-use', async () => {
    const caller = {
      id: 'auth-u-1',
      email: 'invited@example.com',
      app_metadata: { role: 'warehouse_employee', access: { v: 1, pages: { custody: { view: true } } } },
      user_metadata: { displayName: 'موظف مدعو' },
    }
    const { handler, calls } = transpileEdgeHandler('complete-activation', {
      user: caller,
      rowsByTable: {
        app_users: [{
          id: 'usr-wh-emp-000099',
          auth_user_id: 'auth-u-1',
          email: 'invited@example.com',
          username: 'invited',
          role: 'warehouse_employee',
          employee_id: 'WH-EMP-000099',
          department: 'المخازن',
          status: 'pending_activation',
        }],
      },
    })

    const res = await handler(new Request('https://edge.invalid', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'complete_activation' }),
    }))
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.success).toBe(true)
    expect(json.username).toBe('invited')
    expect(calls.some((c) => c.kind === 'rpc:complete_employee_activation')).toBe(true)

    const { handler: activeHandler } = transpileEdgeHandler('complete-activation', {
      user: caller,
      rowsByTable: {
        app_users: [{
          id: 'usr-wh-emp-000099',
          auth_user_id: 'auth-u-1',
          email: 'invited@example.com',
          username: 'invited',
          status: 'active',
        }],
      },
    })
    const replayRes = await activeHandler(new Request('https://edge.invalid', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'complete_activation' }),
    }))
    expect(replayRes.status).toBe(400)
    expect((await replayRes.json()).code).toBe('ACTIVATION_LINK_ALREADY_USED')
  })

  it('telegram-bot disables registration by default when ENABLE_TELEGRAM_REGISTRATION is unset', async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }))
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchSpy as any
    try {
      const { handler, calls } = transpileEdgeHandler('telegram-bot', {
        rowsByTable: { telegram_processed_updates: [] },
      })
      const res = await handler(new Request('https://edge.invalid', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-telegram-bot-api-secret-token': 'tg-secret',
        },
        body: JSON.stringify({
          update_id: 1001,
          message: { chat: { id: 42 }, from: { id: 42 }, text: '/start' },
        }),
      }))
      expect(res.status).toBe(200)
      expect(calls.some((c) => c.kind === 'insert:registration_requests')).toBe(false)
      expect(fetchSpy).toHaveBeenCalled()
      const sentBody = JSON.parse(String((fetchSpy.mock.calls[0] as any)[1].body))
      expect(sentBody.text).toContain('تم إيقاف التسجيل عبر بوت تيليجرام')
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
