import { LitElement, css, html } from 'lit'
import { customElement, state } from 'lit/decorators.js'
import '@awesome.me/webawesome/dist/components/button/button.js'
import { subscribeToLocale, t } from '../../i18n/i18n'
import type { TranslationKey } from '../../i18n/en'
import { copyText } from '../../services/clipboard'
import { renderCopyButton } from '../../theme/copy-button'
import { toolStyles } from '../../theme/tool-styles'
import {
  convertColor,
  type ColorError,
  type ColorFormat,
  type ColorValues,
} from './color-converter.core'

const formats = ['hex', 'rgb', 'hsl'] as const
const labels: Record<
  ColorFormat,
  {
    input: TranslationKey
    convert: TranslationKey
    result: TranslationKey
    copy: TranslationKey
  }
> = {
  hex: {
    input: 'color.hexInput',
    convert: 'color.convertHex',
    result: 'color.hexResult',
    copy: 'color.copyHex',
  },
  rgb: {
    input: 'color.rgbInput',
    convert: 'color.convertRgb',
    result: 'color.rgbResult',
    copy: 'color.copyRgb',
  },
  hsl: {
    input: 'color.hslInput',
    convert: 'color.convertHsl',
    result: 'color.hslResult',
    copy: 'color.copyHsl',
  },
}
const errorKeys: Record<ColorError, TranslationKey> = {
  empty: 'color.errorEmpty',
  invalid: 'color.errorInvalid',
  range: 'color.errorRange',
}

@customElement('color-converter-tool')
export class ColorConverter extends LitElement {
  @state() private inputs: ColorValues = convertColor('hex', '#000000')
  @state() private result: ColorValues | null = convertColor('hex', '#000000')
  @state() private picker = '#000000'
  @state() private error: ColorError | '' = ''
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
  private convert(format: ColorFormat, value: string) {
    this.error = ''
    this.notice = ''
    try {
      const result = convertColor(format, value)
      this.inputs = result
      this.result = result
      this.picker = result.hex
    } catch (error) {
      const message = error instanceof Error ? error.message : 'invalid'
      this.error = (
        ['empty', 'invalid', 'range'].includes(message) ? message : 'invalid'
      ) as ColorError
      this.result = null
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
  render() {
    return html`<section class="tool" aria-labelledby="title">
      <p class="eyebrow">${t('color.eyebrow')}</p>
      <h1 id="title">${t('tools.color.title')}</h1>
      <p class="description">${t('color.hint')}</p>
      <div class="inputs">
        ${formats.map(
          (format) =>
            html`<div class="row">
              <label for=${format}
                >${t(labels[format].input)}
                <input
                  id=${format}
                  type="text"
                  placeholder=${t(`color.${format}Placeholder`)}
                  .value=${this.inputs[format]}
                  @input=${(event: Event) => {
                    this.inputs = {
                      ...this.inputs,
                      [format]: (event.target as HTMLInputElement).value,
                    }
                    this.result = null
                    this.error = ''
                    this.notice = ''
                  }} /></label
              ><wa-button
                variant="brand"
                appearance="filled"
                @click=${() => this.convert(format, this.inputs[format])}
                >${t(labels[format].convert)}</wa-button
              >
            </div>`,
        )}
      </div>
      ${this.error ? html`<p class="error" role="alert">${t(errorKeys[this.error])}</p>` : ''}
      <div class="picker">
        <label for="picker"
          >${t('color.picker')}<input
            id="picker"
            type="color"
            .value=${this.picker}
            @input=${(event: Event) => this.convert('hex', (event.target as HTMLInputElement).value)}
        /></label>
        ${this.result ? html`<div class="preview" role="img" aria-label=${t('color.preview')} style=${`background-color: ${this.result.hex}`}></div>` : ''}
      </div>
      ${
        this.result
          ? html`<div class="results">
              ${formats.map(
                (format) =>
                  html`<div class="row">
                    <label
                      >${t(labels[format].result)}<textarea
                        class="result-value"
                        rows="1"
                        readonly
                        .value=${this.result![format]}
                      ></textarea>
                    </label>
                    ${renderCopyButton(t(labels[format].copy), () =>
                      this.copy(this.result![format]),
                    )}
                  </div>`,
              )}
            </div>`
          : ''
      }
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
      .description,
      .error {
        overflow-wrap: anywhere;
        word-break: keep-all;
      }
      .hint {
        color: var(--tool-muted);
        font-size: 0.875rem;
        line-height: 1.5;
      }
      .inputs {
        --wa-color-brand-fill-normal: color-mix(
          in srgb,
          var(--tool-field),
          var(--tool-primary) 12%
        );
        --wa-color-brand-on-normal: light-dark(
          color-mix(in srgb, var(--tool-primary), var(--tool-text) 24%),
          var(--tool-focus)
        );
      }
      .row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: end;
        gap: 8px;
        margin-top: 12px;
      }
      label {
        min-width: 0;
        margin: 0;
      }
      input {
        box-sizing: border-box;
        min-width: 0;
        min-height: 48px;
        border: 1px solid transparent;
        border-radius: 14px;
        background: var(--tool-field);
        color: var(--tool-text);
      }
      input:not([type='color']) {
        display: block;
        width: 100%;
        padding: 10px;
        font:
          0.875rem/1.5 ui-monospace,
          monospace;
      }
      input[type='text'],
      input[type='color'] {
        margin-top: 8px;
      }
      input:focus-visible {
        outline: 2px solid var(--tool-focus);
        outline-offset: 3px;
      }
      .picker {
        display: flex;
        align-items: end;
        gap: 16px;
        margin-top: 24px;
      }
      input[type='color'] {
        display: block;
        width: 72px;
        height: 48px;
        padding: 4px;
        cursor: pointer;
      }
      .preview {
        box-sizing: border-box;
        width: 96px;
        height: 48px;
        border: 1px solid color-mix(in srgb, var(--tool-text) 35%, transparent);
        border-radius: 14px;
      }
      .results {
        margin-top: 24px;
      }
      .results label {
        display: flex;
        align-items: center;
        gap: 8px;
        white-space: nowrap;
      }
      .results wa-button:hover::part(button) {
        background: color-mix(in srgb, var(--tool-field), var(--tool-text) 8%);
      }
      @media (max-width: 700px) {
        .tool {
          padding: 16px;
        }
        .inputs .row {
          grid-template-columns: 1fr;
        }
        .results label {
          flex-direction: column;
          align-items: stretch;
          white-space: normal;
        }
      }
      @media (forced-colors: active) {
        input,
        .preview {
          border-color: ButtonText;
        }
        .preview {
          forced-color-adjust: none;
        }
      }
    `,
  ]
}
