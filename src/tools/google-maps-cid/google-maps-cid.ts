import { LitElement, css, html } from 'lit'
import { customElement, state } from 'lit/decorators.js'
import { subscribeToLocale, t } from '../../i18n/i18n'
import { copyText } from '../../services/clipboard'
import { renderCopyButton } from '../../theme/copy-button'
import { toolStyles } from '../../theme/tool-styles'
import { extractMapsCid } from './google-maps-cid.core'

const resultFields = {
  decimal: ['mapsCid.decimal', 'mapsCid.copyDecimal'],
  hexadecimal: ['mapsCid.hexadecimal', 'mapsCid.copyHexadecimal'],
  mapsUrl: ['mapsCid.mapsUrl', 'mapsCid.copyMapsUrl'],
} as const

@customElement('google-maps-cid-tool')
export class GoogleMapsCid extends LitElement {
  @state() private input = ''
  @state() private notice: 'status.copied' | 'status.copyFailed' | '' = ''
  private unsubscribe?: () => void

  connectedCallback() {
    super.connectedCallback()
    this.unsubscribe = subscribeToLocale(() => this.requestUpdate())
  }

  disconnectedCallback() {
    this.unsubscribe?.()
    super.disconnectedCallback()
  }

  private setInput(event: Event) {
    this.input = (event.target as HTMLTextAreaElement).value
    this.notice = ''
  }

  private async copy(value: string) {
    const input = this.input
    let notice: typeof this.notice
    try {
      await copyText(value)
      notice = 'status.copied'
    } catch {
      notice = 'status.copyFailed'
    }
    if (this.input === input) this.notice = notice
  }

  private renderResult(field: keyof typeof resultFields, value: string) {
    const [label, copyLabel] = resultFields[field]
    return html`<div>
      <label class="result-label" for="result-${field}">${t(label)}</label>
      <div class="result-row">
        <textarea
          class="result-value"
          id="result-${field}"
          rows="2"
          readonly
          .value=${value}
        ></textarea>
        ${renderCopyButton(t(copyLabel), () => this.copy(value), !value)}
      </div>
    </div>`
  }

  render() {
    const conversion = extractMapsCid(this.input)
    const result = 'error' in conversion ? null : conversion
    const error =
      'error' in conversion && conversion.error !== 'empty'
        ? conversion.error
        : null

    return html`<section class="tool" aria-labelledby="title">
      <h1 id="title">${t('tools.mapsCid.title')}</h1>
      <p class="description">${t('tools.mapsCid.description')}</p>

      <div class="panels">
        <div>
          <label for="input">${t('mapsCid.input')}</label>
          <textarea
            id="input"
            rows="3"
            placeholder=${t('mapsCid.placeholder')}
            spellcheck="false"
            autocomplete="off"
            autocapitalize="off"
            aria-describedby=${error ? 'input-hint input-error' : 'input-hint'}
            aria-invalid=${Boolean(error)}
            .value=${this.input}
            @input=${this.setInput}
          ></textarea>
          <p class="hint" id="input-hint">${t('mapsCid.hint')}</p>
          ${error ? html`<p class="error" role="alert" id="input-error">${t(`mapsCid.error.${error}`)}</p>` : ''}
        </div>

        <section aria-labelledby="result-title">
          <h2 id="result-title">${t('mapsCid.result')}</h2>
          <div class="results">
            ${this.renderResult('decimal', result?.decimal ?? '')}
            ${this.renderResult('hexadecimal', result?.hexadecimal ?? '')}
            ${this.renderResult('mapsUrl', result?.mapsUrl ?? '')}
          </div>
          <p class="hint" role="status">${this.notice ? t(this.notice) : ''}</p>
        </section>
      </div>
    </section>`
  }

  static styles = [
    toolStyles,
    css`
      .panels {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 24px;
      }
      #input {
        min-height: 120px;
        overflow-wrap: anywhere;
      }
      .hint {
        margin: 8px 0 0;
        color: var(--tool-muted);
        font-size: 0.875rem;
        line-height: 1.5;
      }
      .hint:empty {
        margin: 0;
      }
      h2 {
        margin: 0 0 12px;
        font-size: 1rem;
        font-weight: 600;
      }
      .results {
        display: grid;
        gap: 12px;
      }
      .result-label {
        margin: 0 0 4px;
        color: var(--tool-muted);
        font-size: 0.875rem;
      }
      .result-row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: end;
        gap: 8px;
      }
      @media (max-width: 720px) {
        .panels {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ]
}
