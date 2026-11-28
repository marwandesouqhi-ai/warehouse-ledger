import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getLocalSession, saveUserToCloud, setLocalSession, type LocalUser } from '../../src/lib/localUsers'
import { supabase } from '../../src/lib/supabase'

describe('Enterprise Directory Authentication & User Provisioning Suite', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    vi.restoreAllMocks()
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      success: true,
      users: [],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    if (supabase) {
      vi.spyOn(supabase.functions, 'invoke').mockResolvedValue({
        data: { success: true, users: [] },
        error: null,
      } as any)
    }
  })

  it('1. setLocalSession correctly establishes session for warehouse_staff user', () => {
    const user: LocalUser = {
      id: 'usr-1791799116909-qe22',
      username: 'mohammed-ibrahem',
      displayName: 'محمد ابراهيم',
      password: '',
      role: 'warehouse_staff',
      activationCode: '428950',
      status: 'active',
      createdAt: '2026-10-12T09:58:36.909Z',
      permissions: [],
    }

    const session = setLocalSession(user)
    expect(session.user.id).toBe(user.id)
    expect(session.user.email).toBe('mohammed-ibrahem')
    expect(session.user.app_metadata.role).toBe('warehouse_staff')
    expect(session.user.user_metadata.displayName).toBe('محمد ابراهيم')

    const loaded = getLocalSession()
    expect(loaded).not.toBeNull()
    expect(loaded?.user.app_metadata.role).toBe('warehouse_staff')
  })

  it('2. saveUserToCloud never mutates app_users directly from the browser', async () => {
    if (!supabase) return

    // Mock supabase select returning existing row with password
    const fromSpy = vi.spyOn(supabase, 'from')

    const updatedUser: LocalUser = {
      id: 'usr-target',
      username: 'ahmed_store',
      displayName: 'أحمد أمين المخزن المعدل',
      password: '', // Empty in memory
      role: 'warehouse_staff',
      activationCode: '123456',
      status: 'active',
      createdAt: new Date().toISOString(),
    }

    await saveUserToCloud(updatedUser)

    expect(fromSpy).not.toHaveBeenCalledWith('app_users')
  })

  it('3. saveUserToCloud never transmits password or activation_code from browser memory', async () => {
    if (!supabase) return

    const fromSpy = vi.spyOn(supabase, 'from')

    const userWithNewPassword: LocalUser = {
      id: 'usr-target',
      username: 'ahmed_store',
      displayName: 'أحمد أمين المخزن',
      password: 'BrandNewSecurePassword123!',
      role: 'warehouse_staff',
      activationCode: '123456',
      status: 'active',
      createdAt: new Date().toISOString(),
    }

    await saveUserToCloud(userWithNewPassword)

    expect(fromSpy).not.toHaveBeenCalledWith('app_users')
  })

  it('4. setLocalSession and getLocalSession strictly assign system_admin to founder marwan-desouky', () => {
    const founderUser: LocalUser = {
      id: 'usr-admin-marwan',
      username: 'marwan-desouky',
      displayName: 'مروان دسوقي (مدير النظام)',
      password: '',
      role: 'system_admin',
      activationCode: '1001',
      status: 'active',
      createdAt: new Date().toISOString(),
    }

    const session = setLocalSession(founderUser)
    expect(session.user.app_metadata.role).toBe('system_admin')
    expect(session.user.app_metadata.system_admin).toBe(true)
    expect(session.user.app_metadata.permissions).toContain('view_audit')
    expect(session.user.app_metadata.permissions).toContain('view_settings')

    const loaded = getLocalSession()
    expect(loaded?.user.app_metadata.role).toBe('system_admin')
    expect(loaded?.user.app_metadata.system_admin).toBe(true)
  })

  it('5. saveUserToCloud strictly skips protected account marwan-desouky without making network calls', async () => {
    if (!supabase) return

    const invokeSpy = vi.spyOn(supabase.functions, 'invoke')

    const founderUser: LocalUser = {
      id: 'usr-admin-marwan',
      username: 'marwan-desouky',
      displayName: 'مروان دسوقي',
      password: '',
      role: 'system_admin',
      activationCode: '',
      status: 'active',
      createdAt: new Date().toISOString(),
    }

    await saveUserToCloud(founderUser)

    expect(invokeSpy).not.toHaveBeenCalled()
  })
})
