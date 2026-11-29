import { LitElement, css, html } from 'lit'
import { customElement, state } from 'lit/decorators.js'
import { unsafeHTML } from 'lit/directives/unsafe-html.js'
import DOMPurify from 'dompurify'
import '@awesome.me/webawesome/dist/components/button/button.js'
import { subscribeToLocale, t } from '../../i18n/i18n'
import { downloadText } from '../../services/files'
import { toolStyles } from '../../theme/tool-styles'
import { renderMarkdown } from './markdown-preview.core'

@customElement('markdown-preview-tool')
export class MarkdownPreviewTool extends LitElement {
  @state() private input = ''
  @state() private notice:
    'status.downloadStarted' | 'status.downloadFailed' | '' = ''
  private unsubscribe?: () => void

  connectedCallback() {
    super.connectedCallback()
    this.unsubscribe = subscribeToLocale(() => this.requestUpdate())
  }
  disconnectedCallback() {
    this.unsubscribe?.()
    super.disconnectedCallback()
  }
  private download() {
    try {
      downloadText('markdown.md', this.input, 'text/markdown;charset=utf-8')
      this.notice = 'status.downloadStarted'
    } catch {
      this.notice = 'status.downloadFailed'
    }
  }
  render() {
    const preview = DOMPurify.sanitize(renderMarkdown(this.input), {
      ALLOWED_TAGS: [
        'p',
        'br',
        'hr',
        'h1',
        'h2',
        'h3',
        'h4',
        'h5',
        'h6',
        'blockquote',
        'ul',
        'ol',
        'li',
        'strong',
        'em',
        's',
        'a',
        'pre',
        'code',
        'span',
        'table',
        'thead',
        'tbody',
        'tr',
        'th',
        'td',
      ],
      ALLOWED_ATTR: ['href', 'title', 'target', 'rel', 'class', 'start'],
      ALLOW_DATA_ATTR: false,
    })
    return html`<section class="tool" aria-labelledby="title">
      <h1 id="title">${t('tools.markdown.title')}</h1>
      <p class="description">${t('markdown.policy')}</p>
      <div class="panes">
        <div>
          <label for="input">${t('markdown.input')}</label>
          <textarea
            id="input"
            placeholder=${t('markdown.inputPlaceholder')}
            spellcheck="false"
            .value=${this.input}
            @input=${(event: Event) => {
              this.input = (event.target as HTMLTextAreaElement).value
              this.notice = ''
            }}
          ></textarea>
        </div>
        <section class="preview-pane" aria-labelledby="preview-label">
          <h2 id="preview-label">${t('markdown.preview')}</h2>
          <div class="preview">
            ${this.input ? unsafeHTML(preview) : html`<p class="empty">${t('markdown.empty')}</p>`}
          </div>
        </section>
      </div>
      <div class="actions">
        <wa-button ?disabled=${!this.input} @click=${this.download}
          >${t('actions.download')}</wa-button
        >
        <wa-button
          appearance="plain"
          @click=${() => {
            this.input = ''
            this.notice = ''
          }}
          >${t('actions.reset')}</wa-button
        >
        ${this.notice ? html`<span role="status">${t(this.notice)}</span>` : ''}
      </div>
    </section>`
  }
  static styles = [
    toolStyles,
    css`
      .description {
        overflow-wrap: anywhere;
        word-break: keep-all;
      }
      .panes {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: 16px;
      }
      label,
      .preview-pane > h2 {
        font-size: 1rem;
        font-weight: 600;
        margin: 16px 0 8px;
      }
      textarea,
      .preview {
        min-height: 320px;
        padding: 16px;
        overflow-wrap: anywhere;
      }
      .preview {
        --preview-border: color-mix(
          in srgb,
          var(--tool-surface),
          var(--tool-text) 16%
        );
        --preview-accent: light-dark(
          color-mix(in srgb, var(--tool-primary), var(--tool-text) 12%),
          var(--tool-focus)
        );
        box-sizing: border-box;
        border: 1px solid var(--preview-border);
        border-radius: 16px;
        overflow-x: auto;
        line-height: 1.65;
      }
      .preview .empty {
        color: var(--tool-muted);
      }
      .preview :is(h1, h2, h3, h4, h5, h6) {
        margin: 1.25em 0 0.5em;
        line-height: 1.35;
        letter-spacing: normal;
      }
      .preview h1 {
        font-size: 1.5rem;
      }
      .preview h2 {
        font-size: 1.25rem;
      }
      .preview > :first-child {
        margin-block-start: 0;
      }
      .preview > :last-child {
        margin-block-end: 0;
      }
      .preview blockquote {
        margin-inline: 0;
        padding-inline-start: 12px;
        border-inline-start: 3px solid var(--preview-border);
        color: var(--tool-muted);
      }
      .preview pre {
        overflow-x: auto;
        padding: 12px;
        border: 1px solid transparent;
        border-radius: 12px;
        background: var(--tool-field);
        font:
          0.875rem/1.65 ui-monospace,
          monospace;
      }
      .preview pre code {
        font: inherit;
      }
      .preview :not(pre) > code {
        padding: 0.125em 0.25em;
        border-radius: 4px;
        background: var(--tool-field);
        font:
          0.875em ui-monospace,
          monospace;
      }
      .preview table {
        border-collapse: collapse;
        display: block;
        overflow-x: auto;
      }
      .preview th,
      .preview td {
        border: 1px solid var(--preview-border);
        padding: 6px 10px;
      }
      .preview th {
        background: var(--tool-field);
        font-weight: 600;
      }
      .preview a {
        color: var(--preview-accent);
      }
      .preview a:focus-visible {
        outline: 2px solid var(--tool-focus);
        outline-offset: 3px;
      }
      .preview :is(.hljs-keyword, .hljs-selector-tag, .hljs-literal) {
        color: var(--preview-accent);
        font-weight: 700;
      }
      .preview :is(.hljs-string, .hljs-attr, .hljs-number) {
        text-decoration: underline var(--preview-accent);
        text-underline-offset: 0.16em;
      }
      .preview .hljs-comment {
        color: var(--tool-muted);
        font-style: italic;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        margin-top: 16px;
      }
      .actions wa-button:not([disabled]):hover::part(button) {
        background: color-mix(in srgb, var(--tool-field), var(--tool-text) 8%);
      }
      .actions [role='status'] {
        color: var(--tool-muted);
        font-size: 0.875rem;
      }
      @media (max-width: 700px) {
        .tool {
          padding: 16px;
        }
        .panes {
          grid-template-columns: minmax(0, 1fr);
        }
      }
      @media (forced-colors: active) {
        .preview,
        .preview :is(pre, blockquote, th, td) {
          border-color: ButtonText;
        }
      }
    `,
  ]
}
