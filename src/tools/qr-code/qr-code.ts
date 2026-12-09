import { LitElement, css, html } from 'lit'
import { customElement, state } from 'lit/decorators.js'
import { ifDefined } from 'lit/directives/if-defined.js'
import '@awesome.me/webawesome/dist/components/button/button.js'
import { subscribeToLocale, t } from '../../i18n/i18n'
import type { TranslationKey } from '../../i18n/en'
import { copyText, readPastedImages } from '../../services/clipboard'
import { downloadBlob, readImagePixels } from '../../services/files'
import { renderCopyButton } from '../../theme/copy-button'
import { toolStyles } from '../../theme/tool-styles'
import { createMailto, createQr, decodeQr, safeUrl } from './qr-code.core'

const emailErrorFields = {
  recipientRequired: 'recipient',
  recipientInvalid: 'recipient',
  subjectInvalid: 'subject',
  bodyInvalid: 'body',
} as const

type EmailField = (typeof emailErrorFields)[keyof typeof emailErrorFields]
type InputField = 'input' | EmailField

@customElement('qr-code-tool')
export class QrCodeTool extends LitElement {
  @state() private mode: 'generate' | 'read' = 'generate'
  @state() private inputType: 'text' | 'email' = 'text'
  @state() private input = ''
  @state() private email = { recipient: '', subject: '', body: '' }
  @state() private size = 256
  @state() private svg = ''
  @state() private png: Blob | null = null
  @state() private preview = ''
  @state() private result: string | null = null
  @state() private error: TranslationKey | '' = ''
  @state() private fieldError: {
    field: InputField
    key: TranslationKey
  } | null = null
  @state() private notice: TranslationKey | '' = ''
  @state() private busy = false
  private sequence = 0
  private unsubscribe?: () => void

  connectedCallback() {
    super.connectedCallback()
    this.unsubscribe = subscribeToLocale(() => this.requestUpdate())
  }
  disconnectedCallback() {
    this.sequence++
    this.unsubscribe?.()
    this.revoke()
    super.disconnectedCallback()
  }
  private revoke() {
    if (this.preview) URL.revokeObjectURL(this.preview)
    this.preview = ''
  }
  private clear() {
    this.sequence++
    this.revoke()
    this.svg = ''
    this.png = null
    this.result = null
    this.error = ''
    this.fieldError = null
    this.notice = ''
    this.busy = false
  }
  private reset() {
    this.clear()
    this.input = ''
    this.email = { recipient: '', subject: '', body: '' }
    const file = this.renderRoot.querySelector<HTMLInputElement>('#file')
    if (file) file.value = ''
  }
  private setInputType(type: 'text' | 'email') {
    this.inputType = type
    this.clear()
  }
  private setEmailField(field: EmailField, event: Event) {
    const { value } = event.target as HTMLInputElement | HTMLTextAreaElement
    this.email = { ...this.email, [field]: value }
    this.clear()
  }
  private async showFieldError(field: InputField, key: TranslationKey) {
    const sequence = this.sequence
    this.fieldError = { field, key }
    await this.updateComplete
    if (sequence === this.sequence)
      this.renderRoot.querySelector<HTMLElement>(`#${field}`)?.focus()
  }
  private async generate() {
    this.clear()
    const sequence = this.sequence
    let payload = this.input
    if (this.inputType === 'email') {
      const { recipient, subject, body } = this.email
      const email = createMailto(recipient, subject, body)
      if ('error' in email) {
        await this.showFieldError(
          emailErrorFields[email.error],
          `qr.${email.error}`,
        )
        return
      }
      payload = email.uri
    }
    try {
      const result = await createQr(payload, this.size)
      if (sequence !== this.sequence) return
      this.svg = result.svg
      this.png = result.png
      this.preview = URL.createObjectURL(result.png)
    } catch (error) {
      if (sequence !== this.sequence) return
      const reason = error instanceof Error ? error.message : ''
      if (reason === 'empty') await this.showFieldError('input', 'qr.empty')
      else
        this.error = reason === 'capacity' ? 'qr.capacity' : 'qr.imageInvalid'
    }
  }
  private paste(event: ClipboardEvent) {
    if (this.mode !== 'read') return
    const images = readPastedImages(event)
    if (!images.length) return
    event.preventDefault()
    void this.read(images)
  }
  private async read(files: FileList | readonly File[] | null) {
    this.clear()
    const sequence = this.sequence
    if (!files?.length) return
    if (files.length !== 1) {
      this.error = 'qr.multiple'
      return
    }
    this.busy = true
    try {
      const image = await readImagePixels(files[0]!)
      if (sequence !== this.sequence) return
      const result = decodeQr(image)
      if (result === null) this.error = 'qr.notFound'
      else this.result = result
    } catch (error) {
      if (sequence !== this.sequence) return
      const reason = error instanceof Error ? error.message : ''
      const keys: Record<string, TranslationKey> = {
        fileType: 'qr.fileType',
        fileSize: 'qr.fileSize',
        imageSize: 'qr.imageSize',
      }
      this.error = keys[reason] ?? 'qr.imageInvalid'
    } finally {
      if (sequence === this.sequence) this.busy = false
    }
  }
  private async copy() {
    try {
      await copyText(this.result ?? '')
      this.notice = 'status.copied'
    } catch {
      this.notice = 'status.copyFailed'
    }
  }
  private download(format: 'png' | 'svg') {
    try {
      const blob =
        format === 'png'
          ? this.png
          : new Blob([this.svg], { type: 'image/svg+xml' })
      if (!blob) return
      downloadBlob(`qr-code.${format}`, blob)
      this.notice = 'status.downloadStarted'
    } catch {
      this.notice = 'status.downloadFailed'
    }
  }
  private fieldErrorId(field: InputField) {
    return this.fieldError?.field === field ? `${field}-error` : undefined
  }
  private renderFieldError(field: InputField) {
    if (this.fieldError?.field === field) {
      return html`<p class="error field-error" role="alert" id="${field}-error">
        ${t(this.fieldError.key)}
      </p>`
    }
  }
  private renderEmailFields() {
    return html`
      <label for="recipient">${t('qr.recipient')}</label>
      <input
        id="recipient"
        type="email"
        required
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        aria-invalid=${this.fieldError?.field === 'recipient'}
        aria-describedby=${ifDefined(this.fieldErrorId('recipient'))}
        .value=${this.email.recipient}
        @input=${(event: Event) => this.setEmailField('recipient', event)}
      />
      ${this.renderFieldError('recipient')}
      <label for="subject">${t('qr.subject')}</label>
      <input
        id="subject"
        type="text"
        aria-invalid=${this.fieldError?.field === 'subject'}
        aria-describedby=${ifDefined(this.fieldErrorId('subject'))}
        .value=${this.email.subject}
        @input=${(event: Event) => this.setEmailField('subject', event)}
      />
      ${this.renderFieldError('subject')}
      <label for="body">${t('qr.body')}</label>
      <textarea
        id="body"
        aria-invalid=${this.fieldError?.field === 'body'}
        aria-describedby=${ifDefined(this.fieldErrorId('body'))}
        .value=${this.email.body}
        @input=${(event: Event) => this.setEmailField('body', event)}
      ></textarea>
      ${this.renderFieldError('body')}
    `
  }
  render() {
    const url = this.result === null ? null : safeUrl(this.result)
    return html`<section
      class="tool"
      aria-labelledby="title"
      @paste=${this.paste}
    >
      <h1 id="title">${t('tools.qr.title')}</h1>
      <div class="actions modes" role="group" aria-label=${t('qr.mode')}>
        <wa-button
          aria-pressed=${this.mode === 'generate'}
          @click=${() => {
            this.mode = 'generate'
            this.reset()
          }}
          >${t('qr.generate')}</wa-button
        >
        <wa-button
          aria-pressed=${this.mode === 'read'}
          @click=${() => {
            this.mode = 'read'
            this.inputType = 'text'
            this.reset()
          }}
          >${t('qr.read')}</wa-button
        >
      </div>
      ${
        this.mode === 'generate'
          ? html`
              <fieldset class="input-types">
                <legend>${t('qr.inputType')}</legend>
                <div class="input-type-options">
                  <label>
                    <input
                      type="radio"
                      name="input-type"
                      .checked=${this.inputType === 'text'}
                      @change=${() => this.setInputType('text')}
                    />
                    ${t('qr.inputType.text')}
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="input-type"
                      .checked=${this.inputType === 'email'}
                      @change=${() => this.setInputType('email')}
                    />
                    ${t('qr.inputType.email')}
                  </label>
                </div>
              </fieldset>
              ${
                this.inputType === 'email'
                  ? this.renderEmailFields()
                  : html`
                      <label for="input">${t('qr.input')}</label>
                      <textarea
                        id="input"
                        placeholder=${t('qr.inputPlaceholder')}
                        aria-invalid=${this.fieldError?.field === 'input'}
                        aria-describedby=${ifDefined(this.fieldErrorId('input'))}
                        .value=${this.input}
                        @input=${(e: Event) => {
                          this.input = (e.target as HTMLTextAreaElement).value
                          this.clear()
                        }}
                      ></textarea>
                      ${this.renderFieldError('input')}
                    `
              }
              <label for="size">${t('qr.size')}</label>
              <select
                id="size"
                .value=${String(this.size)}
                @change=${(e: Event) => {
                  this.size = Number((e.target as HTMLSelectElement).value)
                  this.clear()
                }}
              >
                <option value="256">256 × 256</option>
                <option value="512">512 × 512</option>
                <option value="1024">1024 × 1024</option>
              </select>
              <div class="actions stack-on-mobile">
                <wa-button variant="brand" @click=${this.generate}
                  >${t('qr.generateAction')}</wa-button
                ><wa-button appearance="plain" @click=${this.reset}
                  >${t('actions.reset')}</wa-button
                >
              </div>
              ${
                this.preview
                  ? html`<div class="preview">
                        <img
                          src=${this.preview}
                          alt=${t('qr.preview')}
                          width="256"
                          height="256"
                        />
                      </div>
                      <div class="actions stack-on-mobile">
                        <wa-button @click=${() => this.download('png')}
                          >${t('qr.png')}</wa-button
                        ><wa-button @click=${() => this.download('svg')}
                          >${t('qr.svg')}</wa-button
                        >
                      </div>`
                  : ''
              }
            `
          : html`
              <div
                class="drop"
                @dragover=${(event: DragEvent) => {
                  event.preventDefault()
                  const zone = event.currentTarget as HTMLElement
                  zone.toggleAttribute(
                    'data-dragging',
                    event.dataTransfer?.types.includes('Files') ?? false,
                  )
                }}
                @dragleave=${(event: DragEvent) => {
                  const zone = event.currentTarget as HTMLElement
                  if (
                    event.relatedTarget instanceof Node &&
                    zone.contains(event.relatedTarget)
                  )
                    return
                  zone.removeAttribute('data-dragging')
                }}
                @drop=${(event: DragEvent) => {
                  event.preventDefault()
                  const zone = event.currentTarget as HTMLElement
                  zone.removeAttribute('data-dragging')
                  void this.read(event.dataTransfer?.files ?? null)
                }}
              >
                <p class="hint" id="image-input-hint">
                  ${t('qr.imageInputHint')}
                </p>
                <label for="file">${t('qr.file')}</label
                ><input
                  id="file"
                  type="file"
                  aria-describedby="image-input-hint"
                  accept="image/png,image/jpeg,image/webp"
                  @change=${(e: Event) => {
                    const input = e.target as HTMLInputElement
                    void this.read(input.files)
                    input.value = ''
                  }}
                />
              </div>
              ${this.busy ? html`<p class="hint" role="status">${t('qr.processing')}</p>` : ''}
              ${
                this.result !== null
                  ? html`<label for="result">${t('qr.result')}</label
                      ><textarea
                        id="result"
                        readonly
                        .value=${this.result}
                      ></textarea>
                      <div class="actions">
                        ${renderCopyButton(t('actions.copy'), this.copy)}
                        ${url ? html`<a href=${url} target="_blank" rel="noopener noreferrer">${t('qr.open')}</a>` : ''}
                      </div>`
                  : ''
              }
              <div class="actions">
                <wa-button appearance="plain" @click=${this.reset}
                  >${t('actions.reset')}</wa-button
                >
              </div>
            `
      }
      ${this.error ? html`<p class="error" role="alert">${t(this.error)}</p>` : ''}
      ${this.notice ? html`<p class="hint" role="status">${t(this.notice)}</p>` : ''}
    </section>`
  }
  static styles = [
    toolStyles,
    css`
      h1 {
        margin-bottom: 24px;
      }
      label {
        margin: 20px 0 8px;
      }
      .input-types {
        min-inline-size: 0;
        margin: 0;
        padding: 0;
        border: 0;
      }
      .input-types legend {
        padding: 0;
        font-weight: 600;
      }
      .input-type-options {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 16px;
        margin-top: 4px;
      }
      .input-type-options label {
        display: flex;
        align-items: center;
        gap: 8px;
        min-height: 32px;
        margin: 0;
        font-weight: 400;
      }
      input[type='radio'] {
        inline-size: 18px;
        block-size: 18px;
        margin: 0;
        accent-color: var(--tool-primary);
      }
      textarea {
        min-height: 130px;
        padding: 12px;
        overflow-wrap: anywhere;
      }
      textarea[readonly] {
        background: color-mix(
          in srgb,
          var(--tool-field),
          var(--tool-primary) 6%
        );
      }
      select,
      input[type='email'],
      input[type='text'],
      input[type='file'] {
        box-sizing: border-box;
        max-width: 100%;
        color: var(--tool-text);
        font: inherit;
      }
      select,
      input[type='email'],
      input[type='text'] {
        min-height: 44px;
        padding: 8px;
        border: 1px solid transparent;
        border-radius: 14px;
        background: var(--tool-field);
      }
      input[type='email'],
      input[type='text'] {
        width: 100%;
        padding-inline: 12px;
      }
      input[type='file'] {
        font-size: 0.875rem;
      }
      :is(select, input, a):focus-visible {
        outline: 2px solid var(--tool-focus);
        outline-offset: 3px;
      }
      .actions {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
        margin: 16px 0;
      }
      .actions:not(.modes)
        wa-button:not([variant='brand']):hover::part(button) {
        background: color-mix(in srgb, var(--tool-field), var(--tool-text) 8%);
      }
      .modes wa-button::part(button) {
        border-color: var(--app-border);
        background: var(--tool-surface);
      }
      .modes wa-button[aria-pressed='false']:hover::part(button) {
        background: var(--tool-field);
      }
      .modes wa-button[aria-pressed='true']::part(button) {
        border-color: var(--tool-focus);
        background: color-mix(
          in srgb,
          var(--tool-field),
          var(--tool-primary) 12%
        );
      }
      .drop {
        border: 2px dashed
          color-mix(in srgb, var(--tool-field), var(--tool-text) 28%);
        border-radius: 16px;
        padding: 16px;
        margin-top: 20px;
        background: var(--tool-field);
      }
      .drop:focus-within,
      .drop[data-dragging] {
        border-color: var(--tool-focus);
      }
      .drop[data-dragging] {
        background: color-mix(
          in srgb,
          var(--tool-field),
          var(--tool-primary) 12%
        );
      }
      .drop label {
        margin-top: 12px;
      }
      .drop .hint {
        margin: 0;
      }
      input::file-selector-button {
        min-height: 44px;
        margin-inline-end: 8px;
        padding: 6px 12px;
        border: 1px solid var(--app-border);
        border-radius: 12px;
        background: var(--tool-surface);
        color: var(--tool-text);
        font: inherit;
        cursor: pointer;
      }
      input::file-selector-button:hover {
        background: color-mix(
          in srgb,
          var(--tool-surface),
          var(--tool-text) 8%
        );
      }
      .hint,
      .error {
        overflow-wrap: anywhere;
        word-break: keep-all;
      }
      .field-error {
        margin: 8px 0 0;
      }
      .hint {
        color: var(--tool-muted);
        font-size: 0.875rem;
        line-height: 1.5;
      }
      .preview img {
        display: block;
        max-width: 100%;
        height: auto;
        border-radius: 8px;
        background: white;
        forced-color-adjust: none;
      }
      a {
        color: light-dark(var(--tool-primary), var(--tool-focus));
      }
      @media (max-width: 700px) {
        .tool {
          padding: 16px;
        }
      }
      @media (max-width: 480px) {
        .stack-on-mobile {
          display: grid;
        }
      }
      @media (forced-colors: active) {
        select,
        input[type='email'],
        input[type='text'],
        .drop,
        input::file-selector-button,
        .modes wa-button::part(button) {
          border-color: ButtonText;
        }
        .modes wa-button[aria-pressed='true']::part(button),
        .drop:focus-within,
        .drop[data-dragging] {
          border-color: Highlight;
        }
      }
    `,
  ]
}
