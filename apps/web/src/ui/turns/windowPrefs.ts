import {
  clampPosition,
  defaultWindowPosition,
  readWindowPrefs,
  writeWindowPrefs,
  WINDOW_TOP,
  type WindowPrefs,
} from '../windowPrefs'

export type TurnsWindowPrefs = WindowPrefs

export const TURNS_WINDOW_WIDTH = 320
export const TURNS_WINDOW_TOP = WINDOW_TOP

export const turnsPrefsKey = (tableId: string) => `mesa:turns:${tableId}`

export const readTurnsPrefs = (tableId: string): TurnsWindowPrefs => readWindowPrefs(turnsPrefsKey(tableId))
export const writeTurnsPrefs = (tableId: string, prefs: TurnsWindowPrefs): void => writeWindowPrefs(turnsPrefsKey(tableId), prefs)
export const defaultPosition = (viewportWidth: number): { x: number; y: number } =>
  defaultWindowPosition(viewportWidth, TURNS_WINDOW_WIDTH)
export { clampPosition }
