import type { OfflinePreparation } from '../services/pwa'

export function toolOfflineStatus(
  checked: boolean,
  unknown: boolean,
  ready: boolean,
  preparation: OfflinePreparation,
): 'ready' | 'missing' | 'unknown' | 'preparing' {
  if (checked && !unknown) return ready ? 'ready' : 'missing'
  return !checked && preparation === 'preparing' ? 'preparing' : 'unknown'
}
