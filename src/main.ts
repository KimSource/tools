import {
  registerTranslation,
  type Translation,
} from '@awesome.me/webawesome/dist/utilities/localize.js'
import './app/app-shell'
import { ko } from './i18n/ko'
import { initializePwa } from './services/pwa'

const koreanComponentMessages = {
  $code: 'ko',
  $name: '한국어',
  $dir: 'ltr',
  close: ko['actions.close'],
  loading: ko['route.loading'],
} satisfies Pick<Translation, '$code' | '$name' | '$dir' | 'close' | 'loading'>

registerTranslation(koreanComponentMessages)
initializePwa()
