import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => ({ register: vi.fn() }))
vi.mock('virtual:pwa-register', () => ({ registerSW: mock.register }))

type Options = {
  onRegisteredSW: (url: string, registration: ServiceWorkerRegistration) => void
  onRegisterError: () => void
  onNeedRefresh: () => void
}

class Worker extends EventTarget {
  state: ServiceWorkerState = 'installing'
}
class Registration extends EventTarget {
  active: Worker | null = null
  installing: Worker | null = null
  waiting: Worker | null = null
}

describe('offline preparation', () => {
  beforeEach(() => {
    vi.resetModules()
    mock.register.mockReset().mockReturnValue(vi.fn())
    vi.stubGlobal('window', { caches: {}, setTimeout })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('tracks first installation and reports a failed installation', async () => {
    const registration = new Registration()
    const worker = new Worker()
    registration.installing = worker
    vi.stubGlobal('navigator', {
      serviceWorker: { ready: Promise.resolve(registration) },
    })
    const pwa = await import('./pwa')
    pwa.initializePwa()
    const options = mock.register.mock.calls[0]![0] as Options
    options.onRegisteredSW(
      '',
      registration as unknown as ServiceWorkerRegistration,
    )
    expect(pwa.getOfflinePreparation()).toBe('preparing')
    expect(pwa.getUpdateState()).toBe('idle')
    worker.state = 'redundant'
    worker.dispatchEvent(new Event('statechange'))
    await vi.waitFor(() => expect(pwa.getOfflinePreparation()).toBe('failed'))
    registration.active = new Worker()
    registration.dispatchEvent(new Event('updatefound'))
    expect(pwa.getOfflinePreparation()).toBe('ready')
  })

  it('keeps the active version ready during an update and registration errors', async () => {
    const registration = new Registration()
    registration.active = new Worker()
    vi.stubGlobal('navigator', {
      serviceWorker: {
        getRegistration: vi.fn().mockResolvedValue(registration),
      },
    })
    const pwa = await import('./pwa')
    pwa.initializePwa()
    const options = mock.register.mock.calls[0]![0] as Options
    options.onRegisteredSW(
      '',
      registration as unknown as ServiceWorkerRegistration,
    )
    expect(pwa.getUpdateState()).toBe('idle')
    const worker = new Worker()
    registration.installing = worker
    registration.dispatchEvent(new Event('updatefound'))
    expect(pwa.getUpdateState()).toBe('preparing')
    options.onRegisterError()
    await vi.waitFor(() => expect(pwa.getOfflinePreparation()).toBe('ready'))

    registration.installing = null
    registration.waiting = worker
    worker.state = 'installed'
    worker.dispatchEvent(new Event('statechange'))
    expect(pwa.getUpdateState()).toBe('preparing')
    options.onNeedRefresh()
    expect(pwa.getUpdateState()).toBe('ready')
  })

  it('restores the offline state after an update fails and tracks a retry', async () => {
    const registration = new Registration()
    registration.active = new Worker()
    const worker = new Worker()
    registration.installing = worker
    vi.stubGlobal('navigator', { serviceWorker: {} })

    const pwa = await import('./pwa')
    const onChange = vi.fn()
    pwa.subscribeToUpdateState(onChange)
    pwa.initializePwa()
    const options = mock.register.mock.calls[0]![0] as Options
    options.onRegisteredSW(
      '',
      registration as unknown as ServiceWorkerRegistration,
    )
    expect(pwa.getUpdateState()).toBe('preparing')
    expect(pwa.getOfflinePreparation()).toBe('ready')

    registration.installing = null
    worker.state = 'redundant'
    worker.dispatchEvent(new Event('statechange'))
    expect(pwa.getUpdateState()).toBe('idle')
    expect(pwa.getOfflinePreparation()).toBe('ready')

    registration.installing = new Worker()
    registration.dispatchEvent(new Event('updatefound'))
    expect(pwa.getUpdateState()).toBe('preparing')
    expect(onChange).toHaveBeenCalledTimes(3)
  })

  it('reports registration failure when there is no active worker', async () => {
    vi.stubGlobal('navigator', {
      serviceWorker: { getRegistration: vi.fn().mockResolvedValue(undefined) },
    })
    const pwa = await import('./pwa')
    pwa.initializePwa()
    ;(mock.register.mock.calls[0]![0] as Options).onRegisterError()
    await vi.waitFor(() => expect(pwa.getOfflinePreparation()).toBe('failed'))
  })
})
