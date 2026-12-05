import { useSyncExternalStore } from 'react'
import { fetchModuleStates, saveModuleEnabled } from '../lib/modulesRepository'
import { ALL_ENABLED, validateToggle } from './state'
import type { ModuleId, ModuleStates } from './types'

/**
 * Tiny shared store so the sidebar, the route guard and the settings screen all see
 * the same module states without prop drilling.
 */
let states: ModuleStates = ALL_ENABLED
const listeners = new Set<() => void>()

function emit() {
  for (const l of listeners) l()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getModuleStates(): ModuleStates {
  return states
}

export function setModuleStates(next: ModuleStates) {
  states = next
  emit()
}

export function useModuleStates(): ModuleStates {
  return useSyncExternalStore(subscribe, getModuleStates, getModuleStates)
}

/** Loads states from the server; on failure keeps the current ones. */
export async function refreshModuleStates(): Promise<void> {
  const loaded = await fetchModuleStates()
  if (loaded) setModuleStates(loaded)
}

export type ToggleResult = { ok: true } | { ok: false; error: string }

export async function toggleModule(id: ModuleId, enabled: boolean): Promise<ToggleResult> {
  const check = validateToggle(states, id, enabled)
  if (!check.ok) return { ok: false, error: check.reason }
  const saved = await saveModuleEnabled(id, enabled)
  if (!saved.ok) return saved
  setModuleStates({ ...states, [id]: enabled })
  return { ok: true }
}
