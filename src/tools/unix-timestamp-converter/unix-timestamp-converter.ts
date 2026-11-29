import { LitElement, css, html } from 'lit'
import { customElement, state } from 'lit/decorators.js'
import '@awesome.me/webawesome/dist/components/button/button.js'
import type { TranslationKey } from '../../i18n/en'
import { getLocale, subscribeToLocale, t } from '../../i18n/i18n'
import { copyText } from '../../services/clipboard'
import { renderCopyButton } from '../../theme/copy-button'
import { toolStyles } from '../../theme/tool-styles'
import {
  convertTimestamp,
  formatTimestampSeconds,
  type TimestampFormat,
} from './unix-timestamp-converter.core'

const inputFormats: Record<
  TimestampFormat,
  { label: TranslationKey; hint: TranslationKey; example: string }
> = {
  auto: {
    label: 'timestamp.auto',
    hint: 'timestamp.autoHint',
    example: '1704067200',
  },
  seconds: {
    label: 'timestamp.seconds',
    hint: 'timestamp.secondsHint',
    example: '1704067200.125',
  },
  milliseconds: {
    label: 'timestamp.milliseconds',
    hint: 'timestamp.millisecondsHint',
    example: '1704067200125',
  },
  iso: {
    label: 'timestamp.iso',
    hint: 'timestamp.dateHint',
    example: '2024-01-01T09:00:00+09:00',
  },
}

const detectedLabels = {
  seconds: 'timestamp.detectedSeconds',
  milliseconds: 'timestamp.detectedMilliseconds',
  iso: 'timestamp.detectedIso',
} as const

const resultFields = {
  iso: ['timestamp.iso', 'timestamp.copyIso'],
  utc: ['timestamp.utc', 'timestamp.copyUtc'],
  local: ['timestamp.local', 'timestamp.copyLocal'],
  seconds: ['timestamp.seconds', 'timestamp.copySeconds'],
  milliseconds: ['timestamp.milliseconds', 'timestamp.copyMilliseconds'],
} as const

@customElement('unix-timestamp-converter-tool')
export class UnixTimestampConverter extends LitElement {
  @state() private input = ''
  @state() private format: TimestampFormat = 'auto'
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

  private setInput(input: string) {
    this.input = input
    this.notice = ''
  }

  private selectFormat(format: TimestampFormat) {
    this.format = format
    this.notice = ''
  }

  private useCurrentTime() {
    const now = Date.now()
    const value =
      this.format === 'iso'
        ? new Date(now).toISOString()
        : this.format === 'seconds'
          ? formatTimestampSeconds(now)
          : String(now)
    this.setInput(value)
  }

  private async changeUnit(format: TimestampFormat) {
    this.selectFormat(format)
    await this.updateComplete
    this.renderRoot.querySelector<HTMLTextAreaElement>('#result-iso')?.focus()
  }

  private async copy(value: string) {
    const { input, format } = this
    let notice: typeof this.notice
    try {
      await copyText(value)
      notice = 'status.copied'
    } catch {
      notice = 'status.copyFailed'
    }
    if (this.input === input && this.format === format) this.notice = notice
  }

  private resultRow(field: keyof typeof resultFields, value: string) {
    const [label, copyLabel] = resultFields[field]
    return html`<div class="result">
      <label for="result-${field}">${t(label)}</label>
      <div class="result-value-row">
        <textarea
          id="result-${field}"
          class="result-value"
          rows="1"
          readonly
          .value=${value}
        ></textarea>
        ${renderCopyButton(t(copyLabel), () => this.copy(value), !value)}
      </div>
    </div>`
  }

  render() {
    const conversion = convertTimestamp(this.input, this.format)
    const result = 'milliseconds' in conversion ? conversion : null
    const error =
      'error' in conversion && conversion.error !== 'empty'
        ? conversion.error
        : null
    const { hint, example } = inputFormats[this.format]
    const date = result ? new Date(result.milliseconds) : null
    const iso = date?.toISOString() ?? ''
    const local =
      date?.toLocaleString(getLocale(), {
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        fractionalSecondDigits: 3,
        timeZoneName: 'short',
      }) ?? ''
    const alternate = result?.alternateUnit

    return html`<section class="tool" aria-labelledby="title">
      <h1 id="title">${t('tools.timestamp.title')}</h1>
      <div class="input-modes" role="group" aria-label=${t('timestamp.format')}>
        ${(Object.keys(inputFormats) as TimestampFormat[]).map(
          (format) =>
            html`<button
              type="button"
              aria-pressed=${this.format === format}
              @click=${() => this.selectFormat(format)}
            >
              <span aria-hidden="true" ?hidden=${this.format !== format}
                >✓</span
              >
              ${t(inputFormats[format].label)}
            </button>`,
        )}
      </div>

      <div class="panels">
        <div>
          <label for="input" class="panel-title">${t('timestamp.input')}</label>
          <input
            id="input"
            type="text"
            placeholder=${example}
            autocomplete="off"
            spellcheck="false"
            aria-describedby=${error ? 'input-hint input-error' : 'input-hint'}
            aria-invalid=${Boolean(error)}
            .value=${this.input}
            @input=${(event: Event) =>
              this.setInput((event.target as HTMLInputElement).value)}
          />
          <p class="hint input-hint" id="input-hint">${t(hint)}</p>
          <wa-button @click=${this.useCurrentTime}
            >${t('timestamp.now')}</wa-button
          >
          ${
            error
              ? html`<p class="error" role="alert" id="input-error">
                  ${t(error === 'range' ? 'timestamp.errorRange' : 'timestamp.errorInvalid')}
                </p>`
              : ''
          }
        </div>

        <section aria-labelledby="result-title">
          <h2 id="result-title" class="panel-title">
            ${t('timestamp.result')}
          </h2>
          <div class="results">
            ${this.resultRow('iso', iso)}
            ${this.resultRow('utc', iso.replace('T', ' ').replace('Z', ' UTC'))}
            ${this.resultRow('local', local)}
            <div class="numeric-results">
              ${this.resultRow('seconds', result ? formatTimestampSeconds(result.milliseconds) : '')}
              ${this.resultRow('milliseconds', result ? String(result.milliseconds) : '')}
            </div>
          </div>
          ${
            result && this.format === 'auto'
              ? html`<div class="interpretation">
                  <p class="hint" role="status">
                    ${t(detectedLabels[result.format])}
                  </p>
                  ${
                    alternate
                      ? html`<wa-button
                          @click=${() => this.changeUnit(alternate)}
                        >
                          ${t(alternate === 'seconds' ? 'timestamp.switchSeconds' : 'timestamp.switchMilliseconds')}
                        </wa-button>`
                      : ''
                  }
                </div>`
              : ''
          }
          ${
            this.notice
              ? html`<p class="hint copy-notice" role="status">
                  ${t(this.notice)}
                </p>`
              : ''
          }
        </section>
      </div>
    </section>`
  }

  static styles = [
    toolStyles,
    css`
      h1 {
        margin-bottom: 24px;
      }
      .input-modes {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 20px;
      }
      .input-modes button {
        min-width: 64px;
        min-height: 48px;
        padding: 0 16px;
        border: 1px solid var(--app-border);
        border-radius: 14px;
        background: var(--tool-surface);
        color: var(--tool-text);
        font: inherit;
        font-weight: 600;
        cursor: pointer;
      }
      .input-modes button[aria-pressed='true'] {
        border-color: var(--tool-focus);
        background: color-mix(
          in srgb,
          var(--tool-field),
          var(--tool-primary) 12%
        );
      }
      .panels {
        display: grid;
        grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr);
        gap: 24px;
      }
      .panel-title {
        margin: 0 0 12px;
        font-size: 1rem;
        font-weight: 600;
      }
      input {
        display: block;
        box-sizing: border-box;
        width: 100%;
        min-height: 54px;
        padding: 12px;
        border: 1px solid transparent;
        border-radius: 16px;
        background: var(--tool-field);
        color: var(--tool-text);
        font:
          1rem ui-monospace,
          monospace;
      }
      input::placeholder {
        color: var(--tool-muted);
        opacity: 1;
      }
      input:focus-visible,
      .input-modes button:focus-visible {
        outline: 2px solid var(--tool-focus);
        outline-offset: 3px;
      }
      .hint {
        margin: 0;
        color: var(--tool-muted);
        font-size: 0.875rem;
        line-height: 1.5;
        word-break: keep-all;
        overflow-wrap: anywhere;
      }
      .input-hint {
        margin: 8px 0 14px;
      }
      .results,
      .numeric-results {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 10px;
      }
      .result label {
        margin: 0 0 4px;
        color: var(--tool-muted);
        font-size: 0.875rem;
      }
      .result-value-row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: end;
        gap: 8px;
      }
      .interpretation {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 12px;
        margin-top: 12px;
      }
      .copy-notice {
        margin-top: 8px;
      }
      wa-button:not([disabled]):hover::part(button) {
        background: color-mix(in srgb, var(--tool-field), var(--tool-text) 8%);
      }
      @media (min-width: 800px) {
        .numeric-results {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
      @media (max-width: 720px) {
        .panels {
          grid-template-columns: minmax(0, 1fr);
        }
      }
      @media (max-width: 450px) {
        .input-modes {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .input-modes button {
          padding-inline: 8px;
        }
      }
      @media (forced-colors: active) {
        input,
        .input-modes button {
          border-color: ButtonText;
        }
        .input-modes button[aria-pressed='true'] {
          border-color: Highlight;
        }
      }
    `,
  ]
}
