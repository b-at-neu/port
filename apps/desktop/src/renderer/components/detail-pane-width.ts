// The one detail-pane width shared by every screen, persisted in localStorage and restored on launch.
import { createStore, useStore } from '@/renderer/lib/store'
import { parsePaneWidth } from '@/renderer/lib/pane-width'
import type { KeyValueStorage } from '@/types/storage'

const STORAGE_KEY = 'port.paneWidth.v1'

export function readPaneWidth(storage: KeyValueStorage = window.localStorage): number {
  return parsePaneWidth(storage.getItem(STORAGE_KEY))
}

export function savePaneWidth(width: number, storage: KeyValueStorage = window.localStorage): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(width))
  } catch {
    // Best-effort only — a full or blocked localStorage loses the preference, never the app.
  }
}

const widthStore = createStore(readPaneWidth())

export function usePaneWidth(): number {
  return useStore(widthStore)
}

export function getPaneWidth(): number {
  return widthStore.get()
}

export function setPaneWidth(width: number): void {
  widthStore.set(width)
}

export function commitPaneWidth(width: number): void {
  widthStore.set(width)
  savePaneWidth(width)
}
