import { LitElement, css, html } from 'lit'
import { customElement, state } from 'lit/decorators.js'
import '@awesome.me/webawesome/dist/components/button/button.js'
import { subscribeToLocale, t, getLocale } from '../../i18n/i18n'
import { copyText } from '../../services/clipboard'
import { toolStyles } from '../../theme/tool-styles'
import {
  dateToMilliseconds,
  formatTimestampSeconds,
  timestampToMilliseconds,
  type ConversionError,
  type Unit,
} from './unix-timestamp-converter.core'
import type { TranslationKey } from '../../i18n/en'

@customElement('unix-timestamp-converter-tool')
export class UnixTimestampConverter extends LitElement {
  @state() private timestamp = ''
  @state() private date = ''
  @state() private unit: Unit = 'auto'
  @state() private result: number | null = null
  @state() private error: ConversionError | '' = ''
  @state() private detected: 'seconds' | 'milliseconds' | '' = ''
  @state() private notice: 'copied' | 'failed' | '' = ''
  private unsubscribe?: () => void
  connectedCallback() {
    super.connectedCallback()
    this.unsubscribe = subscribeToLocale(() => this.requestUpdate())
  }
  disconnectedCallback() {
    this.unsubscribe?.()
    super.disconnectedCallback()
  }
  private clearResult() {
    this.result = null
    this.error = ''
    this.detected = ''
    this.notice = ''
  }
  private convert(source: 'timestamp' | 'date') {
    this.clearResult()
    try {
      this.result =
        source === 'timestamp'
          ? timestampToMilliseconds(this.timestamp, this.unit)
          : dateToMilliseconds(this.date)
      if (source === 'timestamp' && this.unit === 'auto')
        this.detected =
          this.timestamp.trim().replace(/^[+-]/, '').length === 10
            ? 'seconds'
            : 'milliseconds'
    } catch (error) {
      const message = error instanceof Error ? error.message : 'invalid'
      this.error = (
        ['empty', 'invalid', 'ambiguous', 'range'].includes(message)
          ? message
          : 'invalid'
      ) as ConversionError
    }
  }
  private async copy(value: string) {
    try {
      await copyText(value)
      this.notice = 'copied'
    } catch {
      this.notice = 'failed'
    }
  }
  private resultRow(
    label: TranslationKey,
    copyLabel: TranslationKey,
    value: string,
  ) {
    return html`<div class="result">
      <label>${t(label)}<input readonly .value=${value} /></label
      ><wa-button @click=${() => this.copy(value)}>${t(copyLabel)}</wa-button>
    </div>`
  }
  render() {
    const date = this.result === null ? null : new Date(this.result)
    const errorKeys: Record<ConversionError, TranslationKey> = {
      empty: 'timestamp.errorEmpty',
      invalid: 'timestamp.errorInvalid',
      ambiguous: 'timestamp.errorAmbiguous',
      range: 'timestamp.errorRange',
    }
    return html`<section class="tool" aria-labelledby="title">
      <p class="eyebrow">${t('timestamp.eyebrow')}</p>
      <h1 id="title">${t('tools.timestamp.title')}</h1>
      <div class="panels">
        <div>
          <label for="timestamp">${t('timestamp.timestamp')}</label
          ><input
            id="timestamp"
            type="text"
            inputmode="decimal"
            .value=${this.timestamp}
            @input=${(e: Event) => {
              this.timestamp = (e.target as HTMLInputElement).value
              this.clearResult()
            }}
          />
          <label for="unit">${t('timestamp.unit')}</label
          ><select
            id="unit"
            .value=${this.unit}
            @change=${(e: Event) => {
              this.unit = (e.target as HTMLSelectElement).value as Unit
              this.clearResult()
            }}
          >
            <option value="auto">${t('timestamp.auto')}</option>
            <option value="seconds">${t('timestamp.seconds')}</option>
            <option value="milliseconds">${t('timestamp.milliseconds')}</option>
          </select>
          <p class="hint">${t('timestamp.autoHint')}</p>
          <wa-button variant="brand" @click=${() => this.convert('timestamp')}
            >${t('timestamp.fromTimestamp')}</wa-button
          >
        </div>
        <div>
          <label for="date">${t('timestamp.date')}</label
          ><input
            id="date"
            type="text"
            placeholder="2024-01-01T12:00:00+09:00"
            .value=${this.date}
            @input=${(e: Event) => {
              this.date = (e.target as HTMLInputElement).value
              this.clearResult()
            }}
          />
          <p class="hint">${t('timestamp.dateHint')}</p>
          <wa-button variant="brand" @click=${() => this.convert('date')}
            >${t('timestamp.fromDate')}</wa-button
          >
        </div>
      </div>
      <div class="actions">
        <wa-button
          @click=${() => {
            const now = Date.now()
            this.timestamp = String(now)
            this.unit = 'milliseconds'
            this.date = new Date(now).toISOString()
            this.clearResult()
            this.result = now
          }}
          >${t('timestamp.now')}</wa-button
        >
      </div>
      ${this.error ? html`<p class="error" role="alert">${t(errorKeys[this.error])}</p>` : ''}
      ${this.detected ? html`<p class="hint" role="status">${t(this.detected === 'seconds' ? 'timestamp.detectedSeconds' : 'timestamp.detectedMilliseconds')}</p>` : ''}
      ${date && this.result !== null ? html`<div class="results">${this.resultRow('timestamp.seconds', 'timestamp.copySeconds', formatTimestampSeconds(this.result))}${this.resultRow('timestamp.milliseconds', 'timestamp.copyMilliseconds', String(this.result))}${this.resultRow('timestamp.utc', 'timestamp.copyUtc', date.toISOString().replace('T', ' ').replace('Z', ' UTC'))}${this.resultRow('timestamp.local', 'timestamp.copyLocal', date.toLocaleString(getLocale(), { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3, timeZoneName: 'long' }))}${this.resultRow('timestamp.iso', 'timestamp.copyIso', date.toISOString())}</div>` : ''}
      ${this.notice ? html`<p class="hint" role="status">${t(this.notice === 'copied' ? 'status.copied' : 'status.copyFailed')}</p>` : ''}
    </section>`
  }
  static styles = [
    toolStyles,
    css`
      .eyebrow {
        margin: 0 0 8px;
        color: var(--tool-muted);
        font-size: 0.875rem;
      }
      h1 {
        margin-bottom: 24px;
      }
      .panels {
        --wa-color-brand-fill-loud: light-dark(
          var(--tool-primary),
          color-mix(in srgb, var(--tool-primary), var(--tool-surface) 16%)
        );
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 24px;
      }
      label {
        margin: 12px 0 8px;
      }
      input,
      select {
        box-sizing: border-box;
        max-width: 100%;
        min-height: 44px;
        border: 1px solid transparent;
        border-radius: 14px;
        background: var(--tool-field);
        color: var(--tool-text);
        padding: 10px;
        font: inherit;
      }
      input {
        display: block;
        width: 100%;
        margin-top: 8px;
        font-variant-numeric: tabular-nums;
      }
      input::placeholder {
        color: var(--tool-muted);
        opacity: 1;
      }
      input:focus-visible,
      select:focus-visible {
        outline: 2px solid var(--tool-focus);
        outline-offset: 3px;
      }
      .hint {
        color: var(--tool-muted);
        font-size: 0.875rem;
        line-height: 1.5;
        word-break: keep-all;
        overflow-wrap: anywhere;
      }
      .actions,
      .results {
        margin-top: 24px;
      }
      .result {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: end;
        gap: 8px;
      }
      .result label {
        min-width: 0;
        margin: 8px 0 0;
      }
      .result input {
        min-height: 48px;
        background: color-mix(
          in srgb,
          var(--tool-field),
          var(--tool-primary) 6%
        );
        font:
          600 0.875rem/1.5 ui-monospace,
          monospace;
      }
      wa-button:not([variant='brand']):hover::part(button) {
        background: color-mix(in srgb, var(--tool-field), var(--tool-text) 8%);
      }
      @media (max-width: 700px) {
        .tool {
          padding: 16px;
        }
        .panels,
        .result {
          grid-template-columns: 1fr;
        }
      }
      @media (forced-colors: active) {
        input,
        select {
          border-color: ButtonText;
        }
      }
    `,
  ]
}
