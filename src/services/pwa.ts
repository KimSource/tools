import { registerSW } from 'virtual:pwa-register'

let update: ((reloadPage?: boolean) => Promise<void>) | undefined
export type OfflinePreparation = 'unknown' | 'preparing' | 'ready' | 'failed'
let preparation: OfflinePreparation = 'unknown'
export type UpdateState = 'idle' | 'preparing' | 'ready'
let updateState: UpdateState = 'idle'
const updateListeners = new Set<() => void>()
const preparationListeners = new Set<() => void>()

function setPreparation(next: OfflinePreparation): void {
  if (preparation === next) return
  preparation = next
  preparationListeners.forEach((listener) => listener())
}
export function getOfflinePreparation(): OfflinePreparation {
  return preparation
}
export function subscribeToOfflinePreparation(
  listener: () => void,
): () => void {
  preparationListeners.add(listener)
  return () => preparationListeners.delete(listener)
}

function setUpdateState(next: UpdateState): void {
  if (updateState === next) return
  updateState = next
  updateListeners.forEach((listener) => listener())
}

function observeRegistration(registration: ServiceWorkerRegistration): void {
  const observedUpdates = new WeakSet<ServiceWorker>()
  const observe = () => {
    if (registration.active) {
      setPreparation('ready')
      const worker = registration.installing
      if (worker?.state !== 'installing' || observedUpdates.has(worker)) return
      observedUpdates.add(worker)
      if (updateState === 'idle') setUpdateState('preparing')
      worker.addEventListener('statechange', () => {
        if (updateState !== 'preparing') return
        if (worker.state !== 'redundant' && worker.state !== 'activated') return
        const replacement = registration.installing
        if (
          replacement &&
          replacement !== worker &&
          replacement.state === 'installing'
        ) {
          observe()
        } else if (registration.waiting?.state !== 'installed') {
          setUpdateState('idle')
        }
      })
      return
    }
    const worker = registration.installing || registration.waiting
    if (!worker) {
      setPreparation('unknown')
      return
    }
    setPreparation('preparing')
    worker.addEventListener('statechange', () => {
      if (registration.active || worker.state === 'activated')
        setPreparation('ready')
      else if (worker.state === 'redundant') {
        window.setTimeout(() => {
          if (registration.active) setPreparation('ready')
          else if (
            registration.installing &&
            registration.installing !== worker
          )
            observe()
          else if (registration.waiting) observe()
          else setPreparation('failed')
        }, 0)
      }
    })
  }
  registration.addEventListener('updatefound', observe)
  observe()
}

export function initializePwa(): void {
  if (!('serviceWorker' in navigator) || !('caches' in window)) return
  update = registerSW({
    immediate: true,
    onRegisteredSW: (_url, registration) => {
      if (registration) observeRegistration(registration)
    },
    onRegisterError: () => {
      void navigator.serviceWorker
        .getRegistration()
        .then((registration) => {
          if (registration?.active) observeRegistration(registration)
          else setPreparation('failed')
        })
        .catch(() => setPreparation('unknown'))
    },
    onOfflineReady: () => {
      void navigator.serviceWorker.ready.then(() => setPreparation('ready'))
    },
    onNeedRefresh: () => setUpdateState('ready'),
  }) as (reloadPage?: boolean) => Promise<void>
}
export function getUpdateState(): UpdateState {
  return updateState
}
export async function applyUpdate(): Promise<void> {
  await update?.(true)
}
export function subscribeToUpdateState(listener: () => void): () => void {
  updateListeners.add(listener)
  return () => updateListeners.delete(listener)
}

export async function getCachedToolIds(
  tools: readonly { id: string; offlineAssetPatterns: readonly string[] }[],
): Promise<Set<string>> {
  const ready = new Set<string>()
  if (!('caches' in window)) return ready
  const appBase = new URL(import.meta.env.BASE_URL, window.location.origin)
  const builtAssets = new URL('assets/', appBase).href
  const navigationDocument = new URL('index.html', appBase).href
  const favicon = new URL('favicon.svg', appBase).href
  const manifest = new URL('manifest.webmanifest', appBase).href
  const documentVersion = document.querySelector<HTMLMetaElement>(
    'meta[name="offline-document-version"]',
  )?.content
  const assetMetadata = document.querySelector<HTMLMetaElement>(
    'meta[name="offline-build-assets"]',
  )?.content
  if (!documentVersion || !assetMetadata) return ready
  let buildAssets: Map<string, string[]>
  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(assetMetadata))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
      return ready
    const entries = Object.entries(parsed)
    if (
      !entries.every(
        ([, deps]) =>
          Array.isArray(deps) && deps.every((dep) => typeof dep === 'string'),
      )
    )
      return ready
    buildAssets = new Map(
      entries.map(([file, deps]) => [
        new URL(file, appBase).href,
        (deps as string[]).map((dep) => new URL(dep, appBase).href),
      ]),
    )
  } catch {
    return ready
  }
  const requiredAssets = (roots: string[]): Set<string> | undefined => {
    const result = new Set<string>()
    const visit = (url: string): boolean => {
      if (result.has(url)) return true
      const dependencies = buildAssets.get(url)
      if (!dependencies) return false
      result.add(url)
      return dependencies.every(visit)
    }
    return roots.every(visit) ? result : undefined
  }
  const cacheNames = await caches.keys()
  const currentAssetUrls = [
    ...Array.from(
      document.querySelectorAll<HTMLScriptElement>('script[src]'),
    ).map((script) => script.src),
    ...Array.from(
      document.querySelectorAll<HTMLLinkElement>(
        'link[rel="stylesheet"], link[rel="modulepreload"], link[rel="icon"], link[rel="manifest"]',
      ),
    ).map((link) => link.href),
  ].filter(
    (url) => url.startsWith(builtAssets) || url === favicon || url === manifest,
  )
  if (currentAssetUrls.length === 0) return ready
  for (const cacheName of cacheNames) {
    const cache = await caches.open(cacheName)
    const requests = await cache.keys()
    const urls = requests.map((request) => {
      const url = new URL(request.url)
      // Workbox revisions unversioned assets with this cache-key parameter.
      // Keep hashed filenames and all other query parameters intact.
      url.searchParams.delete('__WB_REVISION__')
      return url.href
    })
    const documentRequests = requests.filter((request) => {
      const url = new URL(request.url)
      url.searchParams.delete('__WB_REVISION__')
      return url.href === navigationDocument
    })
    const hasCurrentDocument = (
      await Promise.all(
        documentRequests.map(async (request) => {
          const response = await cache.match(request)
          if (!response) return false
          const cachedDocument = new DOMParser().parseFromString(
            await response.text(),
            'text/html',
          )
          return (
            cachedDocument.querySelector<HTMLMetaElement>(
              'meta[name="offline-document-version"]',
            )?.content === documentVersion
          )
        }),
      )
    ).some(Boolean)
    const hasCurrentShell =
      hasCurrentDocument && currentAssetUrls.every((url) => urls.includes(url))
    if (!hasCurrentShell) continue
    for (const tool of tools) {
      if (
        tool.offlineAssetPatterns.length > 0 &&
        tool.offlineAssetPatterns.every((pattern) => {
          if (pattern.startsWith('/'))
            return urls.includes(new URL(pattern.slice(1), appBase).href)
          const roots = [...buildAssets.keys()].filter((url) =>
            url.includes(pattern),
          )
          const expected = requiredAssets(roots)
          return (
            roots.length > 0 &&
            expected !== undefined &&
            [...expected].every((url) => urls.includes(url))
          )
        })
      )
        ready.add(tool.id)
    }
  }
  return ready
}
