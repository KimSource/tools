import '@awesome.me/webawesome/dist/styles/webawesome.css'
import '@awesome.me/webawesome/dist/components/button/button.js'
import './app-header'
import './update-confirm-dialog'
import { LitElement, css, svg } from 'lit'
import { html, unsafeStatic } from 'lit/static-html.js'
import { customElement } from 'lit/decorators.js'
import { navigate, parseHash, subscribeToRoute, type Route } from './router'
import {
  categories,
  getTool,
  toolRegistry,
  type CategoryId,
} from './tool-registry'
import { filterTools } from './tool-search'
import { toolOfflineStatus } from './offline-status'
import {
  getLocalePreference,
  setLocale,
  subscribeToLocale,
  t,
  type LocalePreference,
} from '../i18n/i18n'
import {
  getResolvedTheme,
  getTheme,
  setTheme,
  subscribeToTheme,
  type Theme,
} from '../theme/theme'
import {
  applyUpdate,
  areAssetsCached,
  isUpdateAvailable,
  getOfflinePreparation,
  subscribeToOfflinePreparation,
  subscribeToPwa,
} from '../services/pwa'

@customElement('app-shell')
export class AppShell extends LitElement {
  private route: Route = parseHash(window.location.hash)
  private searchQuery = ''
  private category: CategoryId | 'all' = 'all'
  private loading = false
  private failed = false
  private unsubscribe?: () => void
  private unsubscribeLocale?: () => void
  private unsubscribeTheme?: () => void
  private unsubscribePwa?: () => void
  private unsubscribePreparation?: () => void
  private updateAvailable = isUpdateAvailable()
  private confirmUpdateOpen = false
  private offlineReady = new Set<string>()
  private offlineChecked = false
  private offlineUnknown = false
  connectedCallback() {
    super.connectedCallback()
    this.unsubscribe = subscribeToRoute((route) => {
      this.route = route
      void this.loadTool(route)
      this.requestUpdate()
    })
    this.unsubscribeLocale = subscribeToLocale(() => this.requestUpdate())
    this.unsubscribeTheme = subscribeToTheme(() => this.requestUpdate())
    this.unsubscribePwa = subscribeToPwa(() => {
      this.updateAvailable = true
      this.requestUpdate()
    })
    this.unsubscribePreparation = subscribeToOfflinePreparation(() => {
      this.requestUpdate()
      if (getOfflinePreparation() === 'ready') void this.refreshOfflineStatus()
    })
    if (getOfflinePreparation() === 'ready') void this.refreshOfflineStatus()
  }
  private async refreshOfflineStatus() {
    this.offlineUnknown = false
    try {
      if (!('serviceWorker' in navigator) || !('caches' in window)) {
        this.offlineUnknown = true
      } else {
        await navigator.serviceWorker.ready
        {
          const ready = await Promise.all(
            toolRegistry.map(
              async (tool) =>
                [
                  tool.id,
                  await areAssetsCached(tool.offlineAssetPatterns),
                ] as const,
            ),
          )
          this.offlineReady = new Set(
            ready.filter(([, isReady]) => isReady).map(([id]) => id),
          )
        }
      }
    } catch {
      this.offlineUnknown = true
    }
    this.offlineChecked = true
    this.requestUpdate()
  }
  disconnectedCallback() {
    this.unsubscribe?.()
    this.unsubscribeLocale?.()
    this.unsubscribeTheme?.()
    this.unsubscribePwa?.()
    this.unsubscribePreparation?.()
    super.disconnectedCallback()
  }
  private async loadTool(route: Route) {
    if (route.kind !== 'tool') return
    const tool = getTool(route.id)
    if (!tool) return
    this.loading = true
    this.failed = false
    try {
      await tool.load()
    } catch {
      if (this.route.kind === 'tool' && this.route.id === route.id)
        this.failed = true
    } finally {
      if (this.route.kind === 'tool' && this.route.id === route.id)
        this.loading = false
      this.requestUpdate()
    }
  }
  private clearFilters() {
    this.searchQuery = ''
    this.category = 'all'
    this.requestUpdate()
  }
  private renderMain() {
    if (this.route.kind === 'home') {
      const filteredTools = filterTools(
        toolRegistry,
        this.searchQuery,
        this.category,
      )
      return html`<section class="intro">
        <p class="eyebrow">${t('app.eyebrow')}</p>
        <h1>${t('home.title')}</h1>
        <p class="description">${t('home.description')}</p>
        <h2>${t('tools.title')}</h2>
        <div class="filters">
          <label for="tool-search">${t('tools.search')}</label>
          <input
            id="tool-search"
            type="search"
            placeholder=${t('tools.searchPlaceholder')}
            .value=${this.searchQuery}
            @input=${(event: Event) => {
              this.searchQuery = (event.target as HTMLInputElement).value
              this.requestUpdate()
            }}
          />
          <fieldset>
            <legend>${t('tools.category')}</legend>
            ${[
              { id: 'all' as const, labelKey: 'tools.all' as const },
              ...categories,
            ].map(
              (category) =>
                html`<label class="category-option">
                  <input
                    type="radio"
                    name="category"
                    .value=${category.id}
                    .checked=${this.category === category.id}
                    @change=${() => {
                      this.category = category.id
                      this.requestUpdate()
                    }}
                  />
                  <span>${t(category.labelKey)}</span>
                </label>`,
            )}
          </fieldset>
        </div>
        ${
          filteredTools.length === 0
            ? html`<div class="empty" role="status">
                <p>${t('tools.noResults')}</p>
                <wa-button @click=${this.clearFilters}
                  >${t('tools.clearFilters')}</wa-button
                >
              </div>`
            : html`<div class="tool-grid">
                ${filteredTools.map(
                  (tool) =>
                    html`<article class="tool-card" data-tool-id=${tool.id}>
                      <div class="card-header">
                        <span class="tool-icon" aria-hidden="true">{ }</span>
                        ${this.renderOfflineStatus(tool.id)}
                      </div>
                      <h3>${t(tool.titleKey)}</h3>
                      <p>${t(tool.descriptionKey)}</p>
                      <wa-button @click=${() => navigate(tool.id)}
                        >${t('actions.open')}</wa-button
                      >
                    </article>`,
                )}
              </div>`
        }
      </section>`
    }
    if (this.route.kind === 'not-found')
      return html`<h1>${t('route.notFound')}</h1>
        <wa-button @click=${() => navigate('')}
          >${t('actions.home')}</wa-button
        >`
    const tool = getTool(this.route.id)
    if (!tool)
      return html`<h1>${t('route.toolNotFound')}</h1>
        <p>${t('route.unknownTool')}</p>
        <wa-button @click=${() => navigate('')}
          >${t('actions.home')}</wa-button
        >`
    if (this.loading) return html`<h1>${t('route.loading')}</h1>`
    if (this.failed)
      return html`<h1>${t('route.loadFailed')}</h1>
        <wa-button @click=${() => void this.loadTool(this.route)}
          >${t('actions.retry')}</wa-button
        >`
    return html`${this.offlineReady.has(tool.id) ? html`<p class="tool-availability">${t('tools.offlineReady')}</p>` : ''}
    ${unsafeStatic(`<${tool.elementTag}></${tool.elementTag}>`)}`
  }
  private renderOfflineStatus(id: string) {
    const state = toolOfflineStatus(
      this.offlineChecked,
      this.offlineUnknown,
      this.offlineReady.has(id),
      getOfflinePreparation(),
    )
    const label = t(
      state === 'ready'
        ? 'tools.offlineReady'
        : state === 'preparing'
          ? 'tools.offlinePreparing'
          : state === 'missing'
            ? 'tools.offlineMissing'
            : 'tools.offlineUnknown',
    )
    return html`<div class="offline-status ${state}">
      <details
        @keydown=${(event: KeyboardEvent) => {
          if (event.key === 'Escape') {
            ;(event.currentTarget as HTMLDetailsElement).open = false
            event.stopPropagation()
          }
        }}
      >
        <summary aria-label=${label} title=${label}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            ${
              state === 'ready'
                ? svg`<path d="m8 12 2.6 2.6L16.5 9" />`
                : state === 'missing' || state === 'preparing'
                  ? svg`<path d="M12 7v9m-3-3 3 3 3-3" />`
                  : svg`<path
                    d="M9.5 9a2.5 2.5 0 1 1 4 2c-1 .7-1.5 1.2-1.5 2.5M12 17h.01"
                  />`
            }
          </svg>
        </summary>
      </details>
      <span class="offline-tooltip">${label}</span>
    </div>`
  }
  private openUpdateDialog() {
    this.confirmUpdateOpen = true
    super.requestUpdate()
  }

  private confirmUpdate() {
    this.confirmUpdateOpen = false
    void applyUpdate()
  }

  private cancelUpdate() {
    this.confirmUpdateOpen = false
    super.requestUpdate()
  }
  private selectLocale(event: Event) {
    setLocale((event as CustomEvent<LocalePreference>).detail)
  }
  private selectTheme(event: Event) {
    setTheme((event as CustomEvent<Theme>).detail)
  }
  render() {
    return html`<app-header
        .updateAvailable=${this.updateAvailable}
        .offlinePreparation=${getOfflinePreparation() === 'ready' ? (!this.offlineChecked || this.offlineUnknown ? 'unknown' : this.offlineReady.size === toolRegistry.length ? 'ready' : 'unknown') : getOfflinePreparation()}
        .localePreference=${getLocalePreference()}
        .themePreference=${getTheme()}
        .resolvedTheme=${getResolvedTheme()}
        @locale-change=${this.selectLocale}
        @theme-change=${this.selectTheme}
        @update-request=${() => this.openUpdateDialog()}
      ></app-header>
      <main class="main">${this.renderMain()}</main>
      <update-confirm-dialog
        .open=${this.confirmUpdateOpen}
        @confirm=${() => this.confirmUpdate()}
        @cancel=${() => this.cancelUpdate()}
      ></update-confirm-dialog>`
  }
  static styles = css`
    :host {
      display: block;
      min-height: 100vh;
      color: var(--app-text);
    }
    .main {
      width: min(1120px, calc(100% - 48px));
      margin: 0 auto;
      padding: 72px 0;
    }
    .intro {
      --home-field: light-dark(#f3f4f6, #2b2e34);
      --home-accent: light-dark(#2563eb, #83afff);
      max-width: 800px;
    }
    .eyebrow {
      color: var(--home-accent);
      font-size: 0.875rem;
      font-weight: 600;
    }
    h1 {
      margin: 12px 0 16px;
      font-size: clamp(2.25rem, 6vw, 4.5rem);
      line-height: 1.05;
      letter-spacing: -0.05em;
    }
    .intro h1 {
      font-size: clamp(2rem, 6vw, 3.75rem);
      line-height: 1.12;
      letter-spacing: -0.04em;
      word-break: keep-all;
    }
    .intro h2 {
      margin-top: 56px;
    }
    .description,
    .tool-card p {
      color: var(--app-muted);
      line-height: 1.6;
      overflow-wrap: anywhere;
      word-break: keep-all;
    }
    .tool-availability {
      color: var(--app-brand);
      font-size: 0.875rem;
      font-weight: 600;
    }
    .filters {
      display: grid;
      gap: 8px;
      margin-bottom: 24px;
    }
    .filters > label,
    legend {
      font-weight: 600;
    }
    input[type='search'] {
      box-sizing: border-box;
      width: 100%;
      min-height: 52px;
      padding: 12px;
      border: 1px solid var(--app-border);
      border-radius: 14px;
      background: var(--home-field);
      color: var(--app-text);
      font: inherit;
    }
    input[type='search']::placeholder {
      color: var(--app-muted);
      opacity: 1;
    }
    fieldset {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      border: 0;
      padding: 0;
      margin: 12px 0 0;
    }
    legend {
      margin-bottom: 8px;
    }
    .category-option {
      position: relative;
    }
    .category-option input {
      position: absolute;
      opacity: 0;
    }
    .category-option span {
      display: block;
      padding: 8px 12px;
      border: 1px solid var(--app-border);
      border-radius: 14px;
      background: var(--app-surface);
      cursor: pointer;
    }
    .category-option input:not(:checked) + span:hover {
      background: var(--home-field);
    }
    .category-option input:checked + span {
      background: color-mix(
        in srgb,
        var(--app-surface),
        var(--home-accent) 12%
      );
      color: var(--app-text);
      border-color: var(--home-accent);
      font-weight: 600;
    }
    .category-option input:focus-visible + span,
    input[type='search']:focus-visible,
    .intro wa-button::part(button):focus-visible {
      outline: 2px solid var(--home-accent);
      outline-offset: 3px;
    }
    .empty {
      color: var(--app-muted);
    }
    .tool-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: var(--app-space-4);
    }
    .tool-card {
      padding: 24px;
      border: 1px solid var(--app-border);
      border-radius: var(--app-radius-lg);
      background: var(--app-surface);
    }
    .tool-card h3 {
      margin: 16px 0 8px;
      font-size: 1.125rem;
      line-height: 1.4;
      overflow-wrap: anywhere;
    }
    .tool-card p {
      margin: 0 0 12px;
    }
    .card-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .offline-status {
      position: relative;
      color: light-dark(#8a5b00, #ffd477);
    }
    .offline-status.ready {
      color: light-dark(#187342, #75dba2);
    }
    .offline-status.preparing,
    .offline-status.missing {
      color: light-dark(#2563eb, #83afff);
    }
    .offline-status summary {
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      cursor: pointer;
      list-style: none;
      border-radius: 8px;
    }
    .offline-status summary::-webkit-details-marker {
      display: none;
    }
    .offline-status summary:focus-visible {
      outline: 2px solid var(--home-accent);
      outline-offset: 2px;
    }
    .offline-status svg {
      width: 24px;
      height: 24px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .offline-status.preparing circle {
      stroke-dasharray: 35 22;
      transform-origin: center;
      animation: offline-spin 1.2s linear infinite;
    }
    @keyframes offline-spin {
      to {
        transform: rotate(360deg);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .offline-status.preparing circle {
        animation: none;
      }
    }
    .offline-status.missing circle {
      stroke-dasharray: 1 3;
    }
    .offline-tooltip {
      position: absolute;
      z-index: 2;
      right: 0;
      top: 100%;
      width: max-content;
      max-width: 200px;
      padding: 8px;
      border: 1px solid var(--app-border);
      border-radius: 8px;
      background: var(--app-surface);
      color: var(--app-text);
      font-size: 0.875rem;
    }
    .offline-status .offline-tooltip {
      display: none;
    }
    .offline-status:has(details[open]) .offline-tooltip {
      display: block;
    }
    .tool-icon {
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      border-radius: var(--app-radius-md);
      background: var(--home-field);
      color: var(--app-muted);
      font-family: ui-monospace, monospace;
    }
    .intro wa-button::part(button) {
      min-height: 44px;
      padding-inline: 16px;
      border-radius: var(--app-radius-md);
      background: var(--home-field);
      color: var(--app-text);
      font-weight: 600;
    }
    .intro wa-button:hover::part(button) {
      background: color-mix(in srgb, var(--home-field), var(--app-text) 8%);
    }
    @media (max-width: 600px) {
      .main {
        width: min(100% - 32px, 1120px);
        padding: 40px 0;
      }
    }
    @media (forced-colors: active) {
      .intro wa-button::part(button) {
        border-color: ButtonText;
      }
      .category-option input:checked + span {
        background: Highlight;
        color: HighlightText;
        border-color: Highlight;
      }
    }
  `
}
declare global {
  interface HTMLElementTagNameMap {
    'app-shell': AppShell
  }
}
