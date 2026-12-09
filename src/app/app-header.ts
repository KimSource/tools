import '@awesome.me/webawesome/dist/components/dropdown/dropdown.js'
import '@awesome.me/webawesome/dist/components/dropdown-item/dropdown-item.js'
import '@awesome.me/webawesome/dist/components/icon/icon.js'
import { LitElement, css, html, nothing, svg } from 'lit'
import { customElement, property } from 'lit/decorators.js'
import { t, type LocalePreference } from '../i18n/i18n'
import { type Theme } from '../theme/theme'
import { type OfflinePreparation, type UpdateState } from '../services/pwa'

const iconDirectory = `${import.meta.env.BASE_URL}font-awesome/`
const headerIcons = {
  language: `${iconDirectory}language.svg`,
  sun: `${iconDirectory}sun.svg`,
  moon: `${iconDirectory}moon.svg`,
  check: `${iconDirectory}check.svg`,
}
const preparationLabels = {
  ready: 'pwa.offlineReady',
  preparing: 'pwa.offlinePreparing',
  failed: 'pwa.offlineFailed',
  unknown: 'pwa.offlineUnknown',
} as const
const preparationPaths = {
  ready: 'm8 12 2.6 2.6L16.5 9',
  preparing: 'M12 7v9m-3-3 3 3 3-3',
  failed: 'M12 7v6m0 4h.01',
  unknown: 'M9.5 9a2.5 2.5 0 1 1 4 2c-1 .7-1.5 1.2-1.5 2.5M12 17h.01',
}

@customElement('app-header')
export class AppHeader extends LitElement {
  @property() updateState: UpdateState = 'idle'
  @property() offlinePreparation: OfflinePreparation = 'unknown'
  @property() localePreference: LocalePreference = 'system'
  @property() themePreference: Theme = 'system'
  @property() resolvedTheme: 'light' | 'dark' = 'light'

  private requestLocaleChange(event: Event) {
    const value = (event as CustomEvent<{ item: { value: string } }>).detail
      .item.value as LocalePreference
    this.dispatchEvent(
      new CustomEvent<LocalePreference>('locale-change', {
        detail: value,
        bubbles: true,
        composed: true,
      }),
    )
  }

  private requestThemeChange(event: Event) {
    const value = (event as CustomEvent<{ item: { value: string } }>).detail
      .item.value as Theme
    this.dispatchEvent(
      new CustomEvent<Theme>('theme-change', {
        detail: value,
        bubbles: true,
        composed: true,
      }),
    )
  }

  private requestUpdateAction() {
    this.dispatchEvent(
      new CustomEvent('update-request', { bubbles: true, composed: true }),
    )
  }

  render() {
    const preparingUpdate = this.updateState === 'preparing'
    const preparation = this.offlinePreparation
    return html`<header class="header">
      <a class="brand" href="/tools/">${t('app.name')}</a>
      <div class="actions">
        <div
          class="preparation ${preparingUpdate ? 'preparing' : preparation}"
          aria-live="polite"
          aria-atomic="true"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle class="ring" cx="12" cy="12" r="9" />
            ${preparingUpdate ? nothing : svg`<path d=${preparationPaths[preparation]} />`}
          </svg>
          <span class="preparation-copy">
            <span
              >${t(preparingUpdate ? 'pwa.updatePreparing' : preparationLabels[preparation])}</span
            >
            ${preparingUpdate && preparation === 'ready' ? html`<small class="preparation-note">${t('pwa.updateOfflineNote')}</small>` : nothing}
          </span>
        </div>
        ${this.updateState === 'ready' ? html`<wa-button variant="brand" size="s" title=${t('pwa.updateAvailable')} @click=${() => this.requestUpdateAction()}>${t('pwa.update')}</wa-button>` : nothing}
        <wa-dropdown @wa-select=${this.requestLocaleChange}>
          <wa-button
            slot="trigger"
            appearance="plain"
            size="s"
            aria-label=${t('settings.language')}
            title=${t('settings.language')}
          >
            <wa-icon src=${headerIcons.language}></wa-icon>
          </wa-button>
          <wa-dropdown-item value="system"
            >${this.localePreference === 'system' ? html`<wa-icon slot="icon" src=${headerIcons.check}></wa-icon>` : ''}${t('settings.system')}</wa-dropdown-item
          >
          <wa-dropdown-item value="ko"
            >${this.localePreference === 'ko' ? html`<wa-icon slot="icon" src=${headerIcons.check}></wa-icon>` : ''}한국어</wa-dropdown-item
          >
          <wa-dropdown-item value="en"
            >${this.localePreference === 'en' ? html`<wa-icon slot="icon" src=${headerIcons.check}></wa-icon>` : ''}English</wa-dropdown-item
          >
        </wa-dropdown>
        <wa-dropdown @wa-select=${this.requestThemeChange}>
          <wa-button
            slot="trigger"
            appearance="plain"
            size="s"
            aria-label=${t('settings.theme')}
            title=${t('settings.theme')}
          >
            <wa-icon
              src=${this.resolvedTheme === 'dark' ? headerIcons.moon : headerIcons.sun}
            ></wa-icon>
          </wa-button>
          <wa-dropdown-item value="system"
            >${this.themePreference === 'system' ? html`<wa-icon slot="icon" src=${headerIcons.check}></wa-icon>` : ''}${t('settings.system')}</wa-dropdown-item
          >
          <wa-dropdown-item value="light"
            >${this.themePreference === 'light' ? html`<wa-icon slot="icon" src=${headerIcons.check}></wa-icon>` : ''}${t('settings.light')}</wa-dropdown-item
          >
          <wa-dropdown-item value="dark"
            >${this.themePreference === 'dark' ? html`<wa-icon slot="icon" src=${headerIcons.check}></wa-icon>` : ''}${t('settings.dark')}</wa-dropdown-item
          >
        </wa-dropdown>
      </div>
    </header>`
  }

  static styles = css`
    :host {
      display: block;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: var(--app-space-4) var(--app-space-6);
      border-bottom: 1px solid var(--app-border);
    }
    .brand {
      color: inherit;
      font-size: 1.125rem;
      font-weight: 700;
      text-decoration: none;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: var(--app-space-2);
    }
    .preparation {
      display: flex;
      align-items: center;
      gap: 6px;
      color: light-dark(#8a5b00, #ffd477);
      font-size: 0.875rem;
      min-width: 0;
    }
    .preparation-copy {
      display: grid;
    }
    .preparation-note {
      color: var(--app-muted);
      font-size: 0.75rem;
    }
    .preparation.ready {
      color: light-dark(#187342, #75dba2);
    }
    .preparation.preparing {
      color: light-dark(#2563eb, #83afff);
    }
    .preparation.failed {
      color: light-dark(#b42332, #ffb4bd);
    }
    .preparation svg {
      width: 22px;
      height: 22px;
      flex: none;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .preparation.preparing .ring {
      stroke-dasharray: 35 22;
      transform-origin: center;
      animation: spin 1.2s linear infinite;
    }
    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .preparation.preparing .ring {
        animation: none;
      }
    }
    .actions wa-button {
      color: var(--app-text);
    }
    .actions wa-icon {
      font-size: 1.1rem;
    }
    .actions wa-icon::part(svg) {
      fill: currentColor;
    }
    @media (max-width: 600px) {
      .preparation span {
        font-size: 0.75rem;
      }
      .actions {
        max-width: 100%;
      }
      .header {
        flex-wrap: wrap;
        gap: 8px;
        padding: 8px var(--app-space-4);
      }
    }
  `
}

declare global {
  interface HTMLElementTagNameMap {
    'app-header': AppHeader
  }
}
