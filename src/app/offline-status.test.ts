import { describe, expect, it } from 'vitest'
import { toolOfflineStatus } from './offline-status'

describe('tool offline status', () => {
  it('shows shared preparation only while the first check is pending', () => {
    expect(toolOfflineStatus(false, false, false, 'preparing')).toBe(
      'preparing',
    )
    expect(toolOfflineStatus(false, false, false, 'failed')).toBe('unknown')
    expect(toolOfflineStatus(true, true, false, 'preparing')).toBe('unknown')
  })
  it('preserves checked tool states while another version is preparing', () => {
    expect(toolOfflineStatus(true, false, true, 'preparing')).toBe('ready')
    expect(toolOfflineStatus(true, false, false, 'preparing')).toBe('missing')
  })
})
