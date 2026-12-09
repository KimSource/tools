import { LitElement, css, html, nothing } from 'lit'
import { customElement, query, state } from 'lit/decorators.js'
import '@awesome.me/webawesome/dist/components/button/button.js'
import { getLocale, subscribeToLocale, t } from '../../i18n/i18n'
import type { TranslationKey } from '../../i18n/en'
import { type ImageFormat, type Size } from '../../image/image-format'
import {
  downloadBlob,
  previewUrl,
  singleFile,
  type PreviewUrl,
} from '../../services/files'
import { toolStyles } from '../../theme/tool-styles'
import {
  cleanedFilename,
  type CleanerSource,
  type DirectionMode,
} from './cleaner.core'
import { cleanSource, loadSource } from './cleaner.image'
import type { Metadata } from './container'
import { orientedSize } from './orientation'

const directions = {
  keep: 'cleaner.direction.keep',
  strip: 'cleaner.direction.strip',
  correct: 'cleaner.direction.correct',
} as const satisfies Record<DirectionMode, TranslationKey>

const metadataKeys: Record<Metadata, TranslationKey> = {
  exif: 'cleaner.meta.exif',
  xmp: 'cleaner.meta.xmp',
  iptc: 'cleaner.meta.iptc',
  comment: 'cleaner.meta.comment',
  thumbnail: 'cleaner.meta.thumbnail',
  text: 'cleaner.meta.text',
  orientation: 'cleaner.meta.orientation',
  icc: 'cleaner.meta.icc',
  other: 'cleaner.meta.other',
  trailing: 'cleaner.meta.trailing',
}

const errors: Readonly<Partial<Record<string, TranslationKey>>> = {
  multiple: 'image.multiple',
  fileType: 'image.fileType',
  fileSize: 'image.fileSize',
  imageSize: 'image.imageSize',
  animation: 'image.animation',
  orientation: 'cleaner.error.orientation',
  icc: 'cleaner.error.icc',
  iccConflict: 'cleaner.error.iccConflict',
  advancedImage: 'cleaner.error.advancedImage',
  advancedColor: 'cleaner.error.advancedColor',
  encode: 'cleaner.error.encode',
  sameFormat: 'cleaner.error.sameFormat',
}

const formats: Record<ImageFormat, string> = {
  jpeg: 'JPEG',
  png: 'PNG',
  webp: 'WebP',
}

interface Selection {
  name: string
  bytes: number
  source: CleanerSource
}

interface Result extends Awaited<ReturnType<typeof cleanSource>> {
  filename: string
  preview: PreviewUrl
}

@customElement('image-metadata-cleaner-tool')
export class ImageMetadataCleaner extends LitElement {
  @query('#file') private fileInput!: HTMLInputElement
  @state() private selection: Selection | null = null
  @state() private result: Result | null = null
  @state() private direction: DirectionMode = 'keep'
  @state() private keepIcc = true
  @state() private busy = false
  @state() private overDrop = false
  @state() private error: { key: TranslationKey; currentFile?: string } | null =
    null
  @state() private status: TranslationKey | '' = ''
  private sequence = 0
  private unsubscribe?: () => void

  connectedCallback() {
    super.connectedCallback()
    this.unsubscribe = subscribeToLocale(() => this.requestUpdate())
  }

  disconnectedCallback() {
    this.sequence++
    this.unsubscribe?.()
    this.clearResult()
    this.selection = null
    this.busy = false
    this.overDrop = false
    this.error = null
    this.status = ''
    super.disconnectedCallback()
  }

  private clearResult() {
    this.result?.preview.revoke()
    this.result = null
  }

  private report(error: unknown, currentFile?: string) {
    this.error = {
      key:
        (error instanceof Error && errors[error.message]) ||
        'image.imageInvalid',
      currentFile,
    }
  }

  private async select(files: FileList | null) {
    if (this.busy || !files?.length) return
    this.clearResult()
    this.error = null
    this.status = ''
    this.busy = true
    const sequence = ++this.sequence
    try {
      const file = singleFile(files)
      if (!file) return
      const source = await loadSource(file)
      if (sequence !== this.sequence) return
      this.selection = { source, name: file.name, bytes: file.size }
      this.direction = 'keep'
      this.keepIcc = true
    } catch (error) {
      if (sequence === this.sequence) this.report(error, this.selection?.name)
    } finally {
      if (sequence === this.sequence) this.busy = false
    }
  }

  private onFileChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement
    void this.select(input.files)
    input.value = ''
  }

  private onDragOver(event: DragEvent) {
    event.preventDefault()
    this.overDrop = !this.busy
  }

  private onDrop(event: DragEvent) {
    event.preventDefault()
    this.overDrop = false
    void this.select(event.dataTransfer?.files ?? null)
  }

  private changed() {
    this.clearResult()
    this.error = null
    this.status = 'cleaner.changed'
  }

  private async clean() {
    if (!this.selection || this.busy) return
    const { source, name } = this.selection
    const sequence = ++this.sequence
    this.clearResult()
    this.error = null
    this.status = 'cleaner.processing'
    this.busy = true
    try {
      const result = await cleanSource(source, {
        direction: this.direction,
        keepIcc: this.keepIcc,
      })
      if (sequence !== this.sequence) return
      this.result = {
        ...result,
        filename: cleanedFilename(name, source.format),
        preview: previewUrl(result.blob),
      }
      this.status = 'cleaner.ready'
    } catch (error) {
      if (sequence === this.sequence) {
        this.report(error)
        this.status = ''
      }
    } finally {
      if (sequence === this.sequence) this.busy = false
    }
  }

  private download() {
    if (!this.result) return
    try {
      downloadBlob(this.result.filename, this.result.blob)
      this.status = 'status.downloadStarted'
    } catch {
      this.status = 'status.downloadFailed'
    }
  }

  private fileDetails(format: ImageFormat, size: Size, bytes: number) {
    const integer = new Intl.NumberFormat(getLocale())
    const mib = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 2 })
    const length =
      bytes < 1024 * 1024
        ? `${integer.format(bytes)} B`
        : `${mib.format(bytes / (1024 * 1024))} MiB`
    return `${formats[format]} · ${integer.format(size.width)} × ${integer.format(size.height)} px · ${length}`
  }

  private metadataList(items: Metadata[]) {
    return items.length
      ? new Intl.ListFormat(getLocale()).format(
          items.map((item) => t(metadataKeys[item])),
        )
      : t('cleaner.none')
  }

  private renderSettings(source: CleanerSource) {
    const needsCorrection = (source.orientation ?? 1) > 1
    const directionHelp = {
      keep: needsCorrection ? 'cleaner.direction.keepHelp' : '',
      strip: needsCorrection ? 'cleaner.direction.stripHelp' : '',
      correct: !needsCorrection
        ? ''
        : source.container.canRotate
          ? source.format === 'png'
            ? 'cleaner.direction.pngHelp'
            : 'cleaner.direction.lossyHelp'
          : 'cleaner.error.advancedColor',
    } as const
    return html`
      <fieldset ?disabled=${this.busy}>
        <legend>${t('cleaner.direction')}</legend>
        ${(Object.keys(directions) as DirectionMode[]).map((mode) => {
          const help = this.direction === mode ? directionHelp[mode] : ''
          return html`
            <label class="choice">
              <input
                type="radio"
                name="direction"
                value=${mode}
                .checked=${this.direction === mode}
                aria-describedby=${help ? 'direction-help' : nothing}
                @change=${() => {
                  this.direction = mode
                  this.changed()
                }}
              />
              ${t(directions[mode])}
            </label>
            ${help ? html`<p class="option-help" id="direction-help">${t(help)}</p>` : nothing}
          `
        })}
      </fieldset>
      <label class="check">
        <input
          type="checkbox"
          .checked=${this.keepIcc}
          ?disabled=${this.busy}
          aria-describedby="icc-help"
          @change=${(event: Event) => {
            this.keepIcc = (event.currentTarget as HTMLInputElement).checked
            this.changed()
          }}
        />
        ${t('cleaner.icc')}
      </label>
      <p class="option-help" id="icc-help">
        ${t(
          !this.keepIcc
            ? 'cleaner.icc.removeHelp'
            : source.container.iccConflict
              ? 'cleaner.error.iccConflict'
              : this.direction === 'correct' && needsCorrection
                ? 'cleaner.icc.correctHelp'
                : 'cleaner.icc.keepHelp',
        )}
      </p>
    `
  }

  render() {
    const { selection, result, error } = this
    const currentFile = error?.currentFile
    return html`
      <section class="tool">
        <h1>${t('tools.cleaner.title')}</h1>
        <p class="description">${t('tools.cleaner.description')}</p>
        <div class="layout">
          <section class="input" aria-labelledby="input-title">
            <h2 id="input-title">${t('cleaner.input')}</h2>
            <div
              class="drop ${this.overDrop ? 'over' : ''}"
              @dragover=${this.onDragOver}
              @dragleave=${() => {
                this.overDrop = false
              }}
              @drop=${this.onDrop}
            >
              <input
                id="file"
                type="file"
                hidden
                aria-label=${t('image.file')}
                accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                @change=${this.onFileChange}
              />
              <wa-button
                ?disabled=${this.busy}
                @click=${() => this.fileInput.click()}
              >
                ${t(selection ? 'cleaner.replace' : 'image.file')}
              </wa-button>
              <span>${t('cleaner.drop')}</span>
            </div>
            ${
              selection
                ? html`
                    <div class="file-info">
                      <strong>${selection.name}</strong>
                      <p>
                        ${this.fileDetails(
                          selection.source.format,
                          orientedSize(
                            selection.source,
                            selection.source.orientation ?? 1,
                          ),
                          selection.bytes,
                        )}
                      </p>
                    </div>
                    ${
                      selection.source.container.parts.some(
                        (part) => part.metadata === 'trailing',
                      )
                        ? html`<p class="muted">
                            ${t('cleaner.trailingHelp')}
                          </p>`
                        : nothing
                    }
                    ${this.renderSettings(selection.source)}
                  `
                : html`<p class="muted">${t('cleaner.inputHelp')}</p>`
            }
            ${
              error
                ? html`<p class="error" role="alert">
                    ${
                      currentFile
                        ? html`${t('cleaner.error.replacement').replace(
                              '{filename}',
                              () => currentFile,
                            )}<br />`
                        : nothing
                    }
                    ${t(error.key)}
                  </p>`
                : nothing
            }
            <wa-button
              variant="brand"
              class="action"
              ?disabled=${!selection || this.busy}
              @click=${this.clean}
            >
              ${t('cleaner.clean')}
            </wa-button>
          </section>
          <section class="result" aria-labelledby="result-title">
            <h2 id="result-title">${t('image.result')}</h2>
            ${
              result && selection
                ? html`
                    <div class="preview">
                      <img
                        src=${result.preview.url}
                        alt=${t('image.resultPreview')}
                      />
                    </div>
                    <div class="file-info">
                      <strong>${result.filename}</strong>
                      <p>
                        ${this.fileDetails(selection.source.format, result, result.blob.size)}
                      </p>
                    </div>
                    <dl>
                      <dt>${t('cleaner.removed')}</dt>
                      <dd>${this.metadataList(result.removed)}</dd>
                      <dt>${t('cleaner.kept')}</dt>
                      <dd>${this.metadataList(result.kept)}</dd>
                    </dl>
                    <p class="muted">
                      ${t(result.reencoded ? 'cleaner.reencoded' : 'cleaner.unchanged')}
                    </p>
                    <wa-button
                      class="action"
                      ?disabled=${this.busy}
                      @click=${this.download}
                    >
                      ${t('cleaner.download')}
                    </wa-button>
                  `
                : html`<p class="empty muted">
                    ${t(this.status || 'cleaner.empty')}
                  </p>`
            }
            <div
              role="status"
              class="status ${this.result && this.status !== 'cleaner.ready' ? '' : 'visually-hidden'}"
            >
              ${this.status ? t(this.status) : ''}
            </div>
          </section>
        </div>
      </section>
    `
  }

  static styles = [
    toolStyles,
    css`
      .layout {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 32px;
      }
      h2 {
        margin: 0 0 14px;
        font-size: 1.18rem;
      }
      .drop,
      .preview,
      .empty {
        background: var(--tool-field);
        border-radius: 16px;
      }
      .drop {
        display: grid;
        justify-items: center;
        gap: 8px;
        padding: 18px 12px;
        outline: 2px dashed transparent;
      }
      .drop.over {
        outline-color: var(--tool-primary);
      }
      .drop span,
      .muted,
      .option-help,
      .file-info p {
        color: var(--tool-muted);
      }
      .file-info {
        margin-block: 14px 18px;
        overflow-wrap: anywhere;
      }
      .file-info p {
        margin: 4px 0 0;
      }
      fieldset {
        border: 0;
        padding: 0;
        margin: 0 0 14px;
        min-inline-size: 0;
      }
      legend {
        padding: 0;
        margin-bottom: 6px;
        font-weight: 600;
      }
      label.choice {
        display: flex;
        align-items: center;
        gap: 8px;
        min-block-size: 32px;
        margin: 0;
        font-weight: 400;
      }
      .choice input {
        flex: none;
        width: 18px;
        height: 18px;
        margin: 0;
        accent-color: var(--tool-primary);
      }
      .choice input:focus-visible {
        outline: 2px solid var(--tool-focus);
        outline-offset: 3px;
      }
      .check {
        margin-bottom: 4px;
      }
      .option-help {
        margin: 2px 0 8px 26px;
      }
      .action {
        margin-block-start: 12px;
      }
      .preview {
        padding: 12px;
        display: grid;
        place-items: center;
        min-height: 136px;
      }
      img {
        display: block;
        max-width: 100%;
        max-height: 380px;
        object-fit: contain;
      }
      .empty {
        margin: 0;
        padding: 22px 16px;
      }
      dl {
        display: grid;
        grid-template-columns: max-content minmax(0, 1fr);
        gap: 6px 12px;
      }
      dt {
        font-weight: 600;
      }
      dd {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .status:not(.visually-hidden) {
        margin-top: 8px;
        color: var(--tool-muted);
      }
      .visually-hidden {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
      }
      @media (max-width: 720px) {
        .layout {
          grid-template-columns: minmax(0, 1fr);
          gap: 26px;
        }
        .action {
          width: 100%;
        }
      }
    `,
  ]
}
