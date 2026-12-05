import { supabase } from './supabase'
import { ALL_ENABLED, parseModuleRows } from '../modules/state'
import type { ModuleId, ModuleStates } from '../modules/types'

const LOCAL_KEY = 'warehouse-ledger-modules'

function readLocal(): ModuleStates {
  try {
    const raw = localStorage.getItem(LOCAL_KEY)
    if (!raw) return ALL_ENABLED
    const parsed = JSON.parse(raw) as Record<string, unknown>
    return parseModuleRows(Object.entries(parsed).map(([id, enabled]) => ({ id, enabled })))
  } catch {
    return ALL_ENABLED
  }
}

/**
 * Module on/off states. Returns null when the server could not be reached, so the caller
 * keeps whatever it has (default: everything enabled) instead of hiding the whole app.
 */
export async function fetchModuleStates(): Promise<ModuleStates | null> {
  if (!supabase) return readLocal()
  const { data, error } = await supabase.from('app_modules').select('id, enabled')
  if (error) return null
  return parseModuleRows(data)
}

export type SaveResult = { ok: true } | { ok: false; error: string }

export async function saveModuleEnabled(id: ModuleId, enabled: boolean): Promise<SaveResult> {
  if (!supabase) {
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify({ ...readLocal(), [id]: enabled }))
      return { ok: true }
    } catch {
      return { ok: false, error: 'تعذر حفظ الإعداد على هذا الجهاز.' }
    }
  }
  // RLS turns a non-admin update into "0 rows", not an error, so ask for the row back.
  const { data, error } = await supabase.from('app_modules').update({ enabled }).eq('id', id).select('id')
  if (error) return { ok: false, error: 'تعذر حفظ الإعداد. حاول مرة أخرى.' }
  if (!data || data.length === 0) return { ok: false, error: 'ليست لديك صلاحية تعديل الموديولات.' }
  return { ok: true }
}
