import { LitElement, css, html, nothing } from 'lit'
import { customElement, state } from 'lit/decorators.js'
import { DateTime } from 'luxon'
import '@awesome.me/webawesome/dist/components/button/button.js'
import { getLocale, subscribeToLocale, t } from '../../i18n/i18n'
import { copyText } from '../../services/clipboard'
import { renderCopyButton } from '../../theme/copy-button'
import { toolStyles } from '../../theme/tool-styles'
import {
  annualOffsets,
  convertTime,
  resolveBaseTime,
} from './time-zone-converter.core'
import data from './time-zones.json'

type Zone = (typeof data)[number]
const utc: Zone = {
  id: 'UTC',
  aliases: ['UTC', 'Etc/UTC'],
  ko: 'UTC',
  en: 'UTC',
  countryKo: '',
  countryEn: '',
}
const valid = (id: string) => DateTime.now().setZone(id).isValid
const zones = [utc, ...data.filter((zone) => valid(zone.id))]
const offsetText = (offset: number) => {
  const seconds = Math.round(Math.abs(offset) * 60)
  const h = String(Math.floor(seconds / 3600)).padStart(2, '0')
  const m = String(Math.floor((seconds % 3600) / 60)).padStart(2, '0')
  const s = seconds % 60
  return `UTC${offset < 0 ? '−' : '+'}${h}:${m}${s ? `:${String(s).padStart(2, '0')}` : ''}`
}

@customElement('time-zone-converter-tool')
export class TimeZoneConverter extends LitElement {
  private local = Intl.DateTimeFormat().resolvedOptions().timeZone
  private localZone = zones.find(
    (zone) => zone.id === this.local || zone.aliases.includes(this.local),
  )
  @state() private base = this.localZone?.id ?? 'UTC'
  @state() private value = DateTime.now()
    .setZone(this.base)
    .toFormat("yyyy-MM-dd'T'HH:mm")
  @state() private selected = 'UTC'
  @state() private targets: string[] = ['UTC']
  @state() private baseSearch = ''
  @state() private targetSearch = ''
  @state() private error: 'invalid' | 'gap' | 'none' | '' = ''
  @state() private possibilities: DateTime[] = []
  @state() private choice = ''
  @state() private results: {
    id: string
    time: DateTime
    dayDifference: number
  }[] = []
  @state() private notice: 'copied' | 'failed' | '' = ''
  @state() private offsets: Record<string, number[]> = {}
  @state() private loading = false
  private generation = 0
  private unsubscribe?: () => void
  connectedCallback() {
    super.connectedCallback()
    this.unsubscribe = subscribeToLocale(() => this.requestUpdate())
    this.scheduleOffsets()
  }
  disconnectedCallback() {
    this.generation++
    this.unsubscribe?.()
    super.disconnectedCallback()
  }
  private scheduleOffsets() {
    const generation = ++this.generation
    const year = Number(this.value.slice(0, 4))
    this.offsets = {}
    this.loading = true
    if (!year || year > 9999) {
      this.loading = false
      return
    }
    let index = 0
    const next = () => {
      if (generation !== this.generation || !this.isConnected) return
      const batch = zones.slice(index, index + 5)
      for (const zone of batch)
        this.offsets[zone.id] = annualOffsets(zone.id, year)
      index += batch.length
      if (index < zones.length) window.setTimeout(next, 0)
      else this.loading = false
    }
    window.setTimeout(next, 0)
  }
  private clear() {
    this.results = []
    this.error = ''
    this.possibilities = []
    this.choice = ''
    this.notice = ''
  }
  private label(zone: Zone, includeOffsets = true) {
    const locale = getLocale()
    const name = locale === 'ko' ? zone.ko : zone.en
    const country = locale === 'ko' ? zone.countryKo : zone.countryEn
    const offsets = includeOffsets
      ? this.offsets[zone.id]?.map(offsetText).join(' / ')
      : undefined
    return `${zone.id === this.base && zone.aliases.includes(this.local) ? `${t('tz.local')} · ` : ''}${name}${country ? ` · ${country}` : ''}${offsets ? ` (${offsets})` : ''} — ${zone.id}`
  }
  private filtered(query: string) {
    const locale = getLocale()
    const normalized = query.toLocaleLowerCase().replaceAll('−', '-')
    return zones
      .filter((z) =>
        [
          z.id,
          ...z.aliases,
          z.ko,
          z.en,
          z.countryKo,
          z.countryEn,
          ...(this.offsets[z.id] ?? []).map(offsetText),
        ]
          .join(' ')
          .toLocaleLowerCase()
          .replaceAll('−', '-')
          .includes(normalized),
      )
      .sort((a, b) => {
        const rank = (z: Zone) =>
          z.aliases.includes(this.local) ? 0 : z.id === 'UTC' ? 1 : 2
        return (
          rank(a) - rank(b) ||
          a[locale].localeCompare(b[locale], locale) ||
          a.id.localeCompare(b.id)
        )
      })
  }
  private select(search: string, selected: string, kind: 'base' | 'target') {
    const list = this.filtered(search)
    const choose = (v: string) => {
      if (!v) return
      if (kind === 'base') {
        this.base = v
        this.clear()
      } else this.selected = v
    }
    return html`<label
        >${t(kind === 'base' ? 'tz.baseSearch' : 'tz.targetSearch')}<input
          type="search"
          placeholder=${t('tz.searchPlaceholder')}
          .value=${search}
          @input=${(e: Event) => {
            const v = (e.target as HTMLInputElement).value
            if (kind === 'base') this.baseSearch = v
            else this.targetSearch = v
          }}
      /></label>
      <label
        >${t(kind === 'base' ? 'tz.base' : 'tz.target')}<select
          @change=${(e: Event) => choose((e.target as HTMLSelectElement).value)}
          @keydown=${(e: KeyboardEvent) => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
            const index = list.findIndex((zone) => zone.id === selected)
            const next =
              index < 0
                ? 0
                : Math.max(
                    0,
                    Math.min(
                      list.length - 1,
                      index + (e.key === 'ArrowDown' ? 1 : -1),
                    ),
                  )
            const zone = list[next]
            if (zone) {
              e.preventDefault()
              choose(zone.id)
            }
          }}
        >
          ${!list.some((z) => z.id === selected) ? html`<option value="" selected>${t(list.length ? 'tz.choose' : 'tz.noResults')}</option>` : nothing}
          ${list.map((z) => html`<option value=${z.id} ?selected=${z.id === selected}>${this.label(z)}</option>`)}
        </select></label
      >`
  }
  private calculate() {
    this.results = []
    this.notice = ''
    this.error = ''
    if (!this.targets.length) {
      this.error = 'none'
      return
    }
    if (!this.filtered(this.baseSearch).some((zone) => zone.id === this.base)) {
      this.error = 'invalid'
      return
    }
    const resolved = resolveBaseTime(this.value, this.base)
    if (resolved.kind !== 'valid') {
      this.error = resolved.kind
      this.possibilities = []
      return
    }
    this.possibilities = resolved.possibilities
    if (resolved.possibilities.length > 1 && !this.choice) return
    const base =
      resolved.possibilities.find(
        (d) => String(d.toMillis()) === this.choice,
      ) ?? resolved.possibilities[0]
    if (!base) {
      this.error = 'invalid'
      return
    }
    this.results = this.targets.map((id) => ({ id, ...convertTime(base, id) }))
  }
  private resultParts(result: (typeof this.results)[number]) {
    const { id, time, dayDifference } = result
    const zone = zones.find((candidate) => candidate.id === id) ?? utc
    const day =
      dayDifference === 0
        ? t('tz.same')
        : `${t(dayDifference < 0 ? 'tz.before' : 'tz.after')} (${dayDifference > 0 ? '+' : ''}${dayDifference})`
    return {
      zone: this.label(zone, false),
      date: time.toFormat('yyyy-MM-dd'),
      time: `${time.toFormat('HH:mm')} ${offsetText(time.offset)}`,
      day,
    }
  }
  private resultText(result: (typeof this.results)[number]) {
    const { zone, date, time, day } = this.resultParts(result)
    return `${zone} · ${date} ${time} · ${day}`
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
      <h1 id="title">${t('tools.timeZone.title')}</h1>
      <p class="description">${t('tz.hint')}</p>
      <label
        >${t('tz.date')}<input
          type="datetime-local"
          .value=${this.value}
          @input=${(e: Event) => {
            const v = (e.target as HTMLInputElement).value
            const previous = this.value.slice(0, 4)
            this.value = v
            this.clear()
            if (v.slice(0, 4) !== previous) this.scheduleOffsets()
          }}
      /></label>
      <p class="hint">
        ${t('tz.year')}: ${this.value.slice(0, 4)}
        ${this.loading ? t('tz.offsetLoading') : ''}
      </p>
      ${!this.localZone && this.base === 'UTC' ? html`<p class="hint">${t('tz.fallback')}</p>` : nothing}
      ${this.select(this.baseSearch, this.base, 'base')}
      ${this.select(this.targetSearch, this.selected, 'target')}
      <wa-button
        @click=${() => {
          if (
            this.filtered(this.targetSearch).some(
              (z) => z.id === this.selected,
            ) &&
            !this.targets.includes(this.selected)
          ) {
            this.targets = [...this.targets, this.selected]
            this.results = []
            this.error = ''
          }
        }}
        >${t('tz.add')}</wa-button
      >
      <ul class="targets">
        ${this.targets.map(
          (id) =>
            html`<li>
              ${this.label(zones.find((z) => z.id === id) ?? utc)}
              <button
                @click=${() => {
                  this.targets = this.targets.filter((target) => target !== id)
                  this.results = []
                  this.error = ''
                }}
                aria-label=${`${t('tz.remove')} ${id}`}
              >
                ${t('tz.remove')}
              </button>
            </li>`,
        )}
      </ul>
      ${
        this.possibilities.length > 1
          ? html`<fieldset class="offsets">
              <legend>${t('tz.ambiguous')}</legend>
              ${this.possibilities.map(
                (date) =>
                  html`<label
                    ><input
                      type="radio"
                      name="offset"
                      .value=${String(date.toMillis())}
                      .checked=${this.choice === String(date.toMillis())}
                      @change=${() => {
                        this.choice = String(date.toMillis())
                        this.results = []
                      }}
                    />${offsetText(date.offset)}</label
                  >`,
              )}
            </fieldset>`
          : nothing
      }
      <wa-button variant="brand" @click=${this.calculate}
        >${t('tz.convert')}</wa-button
      >
      ${this.error ? html`<p class="error" role="alert">${t(this.error === 'gap' ? 'tz.gap' : this.error === 'none' ? 'tz.none' : 'tz.invalid')}</p>` : nothing}
      ${
        this.results.length
          ? html`<div class="results-header">
                <h2>${t('tz.results')}</h2>
                ${renderCopyButton(t('tz.copyAll'), () =>
                  this.copy(
                    this.results
                      .map((result) => this.resultText(result))
                      .join('\n'),
                  ),
                )}
              </div>
              <ul class="results">
                ${this.results.map((result) => {
                  const { zone, date, time, day } = this.resultParts(result)
                  return html`<li>
                    <span class="result-text"
                      ><span class="result-zone">${zone}</span> ·
                      <span class="result-date">${date}</span> ${time} ·
                      <span class="result-day">${day}</span></span
                    >
                    ${renderCopyButton(
                      t('tz.copy').replace('{zone}', result.id),
                      () => this.copy(this.resultText(result)),
                    )}
                  </li>`
                })}
              </ul>`
          : nothing
      }
      ${this.notice ? html`<p class="hint" role="status">${t(this.notice === 'copied' ? 'status.copied' : 'status.copyFailed')}</p>` : nothing}
    </section>`
  }
  static styles = [
    toolStyles,
    css`
      label {
        margin: 16px 0;
      }
      input:not([type='radio']),
      select {
        display: block;
        box-sizing: border-box;
        width: 100%;
        min-height: 44px;
        margin-top: 8px;
        padding: 10px;
        border: 1px solid transparent;
        border-radius: 14px;
        background: var(--tool-field);
        color: var(--tool-text);
        font: inherit;
        font-weight: 400;
      }
      input:focus-visible,
      select:focus-visible,
      button:focus-visible {
        outline: 2px solid var(--tool-focus);
        outline-offset: 3px;
      }
      button {
        min-height: 44px;
        padding: 6px 12px;
        border: 1px solid transparent;
        border-radius: 14px;
        background: var(--tool-field);
        color: var(--tool-text);
        font: inherit;
        font-size: 0.875rem;
        font-weight: 600;
        cursor: pointer;
      }
      .targets button {
        background: transparent;
        color: var(--tool-muted);
      }
      button:hover,
      .targets button:hover,
      wa-button:not([variant='brand']):hover::part(button) {
        background: color-mix(in srgb, var(--tool-field), var(--tool-text) 8%);
      }
      .description,
      .hint,
      .offsets legend,
      .result-text {
        overflow-wrap: anywhere;
        word-break: keep-all;
      }
      .hint {
        color: var(--tool-muted);
        font-size: 0.875rem;
        line-height: 1.5;
      }
      ul {
        padding-inline-start: 1.25rem;
      }
      li {
        margin: 12px 0;
        overflow-wrap: anywhere;
      }
      .offsets {
        min-inline-size: 0;
        margin: 16px 0;
        padding: 8px 12px;
        border: 1px solid transparent;
        border-radius: 14px;
        background: var(--tool-field);
      }
      .offsets legend {
        font-weight: 600;
      }
      .offsets label {
        display: flex;
        align-items: center;
        gap: 8px;
        margin: 8px 0;
      }
      .offsets input {
        accent-color: var(--tool-primary);
      }
      .results-header,
      .results li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .results li {
        padding: 4px 12px;
        border-radius: 14px;
        background: color-mix(
          in srgb,
          var(--tool-field),
          var(--tool-primary) 6%
        );
      }
      .result-text {
        font-weight: 600;
        font-variant-numeric: tabular-nums;
      }
      .result-date {
        white-space: nowrap;
      }
      .result-zone,
      .result-day {
        font-weight: 400;
      }
      .result-day {
        color: var(--tool-muted);
      }
      @media (max-width: 700px) {
        .tool {
          padding: 16px;
        }
      }
      @media (forced-colors: active) {
        input:not([type='radio']),
        select,
        button,
        .offsets {
          border-color: ButtonText;
        }
      }
    `,
  ]
}
