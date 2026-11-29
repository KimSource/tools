import '@awesome.me/webawesome/dist/components/button/button.js'
import '@awesome.me/webawesome/dist/components/icon/icon.js'
import { html } from 'lit'

const copyIcon = `${import.meta.env.BASE_URL}font-awesome/copy.svg`

export function renderCopyButton(
  label: string,
  onCopy: () => void,
  disabled = false,
) {
  return html`<wa-button
    class="copy-button"
    title=${label}
    ?disabled=${disabled}
    @click=${onCopy}
  >
    <wa-icon src=${copyIcon} label=${label}></wa-icon>
  </wa-button>`
}
