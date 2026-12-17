// What this device remembers about how the frame looks (MYDND-337): the rail
// collapsed or not, the sections folded. Never `data.json`, whose keys are a
// closed list of the install's settings (state-layer.md): another device that
// syncs the vault has another screen.
import { createContext, useContext, useState, type ReactNode } from 'react'

/**
 * A small store the host keeps per device: the plugin's
 * `app.loadLocalStorage`/`saveLocalStorage` (per vault, per device), a
 * browser's `localStorage` on the web build. Values are plain JSON.
 */
export interface DeviceStore {
  get: (key: string) => unknown
  set: (key: string, value: unknown) => void
}

/** A store in memory: the test harness's, and any host that has none. */
export function memoryDeviceStore(initial: Record<string, unknown> = {}): DeviceStore {
  const values = new Map(Object.entries(initial))
  return {
    get: key => values.get(key),
    set: (key, value) => void values.set(key, value),
  }
}

const fallback = memoryDeviceStore()
const DeviceContext = createContext<DeviceStore | null>(null)

/** A host with no store gets one in memory of its own, per mount: two mounts never share a rail. */
export function DeviceProvider({ store, children }: { store?: DeviceStore; children: ReactNode }) {
  const [own] = useState(memoryDeviceStore)
  return <DeviceContext.Provider value={store ?? own}>{children}</DeviceContext.Provider>
}

/** This device's store; one in memory outside a provider. */
export const useDeviceStore = (): DeviceStore => useContext(DeviceContext) ?? fallback
