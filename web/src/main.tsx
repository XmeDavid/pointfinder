import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './styles/variable-tag.css'
import i18n, { isLoadingCatalog, languageReady } from './i18n'
import { restoreNativeOperator } from './lib/auth/store'
import { knownSignInConfig } from './lib/auth/oidc'
import { getServices } from './app/player/client'
import { isNative, kv } from './platform'
import { OfflineUpgradeBlocked } from './platform/contracts'
import { applyTheme, THEME_STORAGE_KEY } from './lib/theme'
import { configureNativeViewport } from './platform/runtime'
import { resolveLanguage } from '@pointfinder/i18n'
import { ErrorBoundary, AppErrorFallback } from './components/feedback/ErrorBoundary'
import { LoadingState } from './components/feedback/LoadingState'
import { ErrorState } from './components/feedback/ErrorState'
import { initializeSafeArea } from './platform/safeArea'
import { recoverFromStaleBundle } from './app/staleBundle'
import { preloadResumeTarget } from './app/resume'

const dark = window.matchMedia('(prefers-color-scheme: dark)')
applyTheme()
dark.addEventListener('change', applyTheme)
window.addEventListener('storage', (event) => { if (event.key === THEME_STORAGE_KEY) applyTheme() })
// A tab from before a deploy reloads once when the server no longer has its lazy chunks.
if (!isNative()) recoverFromStaleBundle(window, isLoadingCatalog)
// Back can bring a page out of the browser's memory with a session that has ended since. Load it afresh.
window.addEventListener('pageshow', (event) => { if (event.persisted && knownSignInConfig()?.enabled) window.location.reload() })
const applyDocumentLanguage = () => { document.documentElement.lang = i18n.resolvedLanguage ?? 'en' }
i18n.on('languageChanged', applyDocumentLanguage)
const root = createRoot(document.getElementById('root')!)
const safeAreaReady = initializeSafeArea().catch((error) => {
  console.warn('Native safe areas unavailable; using CSS safe areas', error)
})
if (import.meta.hot) import.meta.hot.dispose(() => { void safeAreaReady.then((stop) => stop?.()) })
function renderStartError(error: unknown, retrying = false) {
  const outdated = error instanceof DOMException && error.name === 'VersionError'
  root.render(<ErrorState title={i18n.t('common.error')} description={error instanceof OfflineUpgradeBlocked || outdated ? i18n.t('playerApp.sync.upgradeBlocked') : undefined} retryLabel={i18n.t('common.retry')} retrying={retrying} onRetry={() => outdated ? window.location.reload() : void start(error)} />)
}
async function start(previousError?: unknown) {
  if (previousError instanceof OfflineUpgradeBlocked) renderStartError(previousError, true)
  try {
    if (isNative()) {
      document.documentElement.classList.add('native-app')
      configureNativeViewport()
      await safeAreaReady
      const language = await kv.get('language')
      if (language) await i18n.changeLanguage(resolveLanguage(language))
      await restoreNativeOperator()
      // The last authorized screen is known before the router decides where `/` goes.
      await preloadResumeTarget()
    }
    applyDocumentLanguage()
    if (!(previousError instanceof OfflineUpgradeBlocked)) root.render(<LoadingState label={i18n.t('common.loading')} />)
    if (import.meta.env.DEV && import.meta.env.VITE_LOCAL_DESIGN && !crypto.randomUUID) {
      // Local HTTP phone previews still have cryptographic random bytes, but no randomUUID helper.
      crypto.randomUUID = () => {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
        const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
        return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
      };
    }
    const services = await getServices()
    const { default: App } = await import('./App')
    if (isNative()) i18n.on('languageChanged', (preferred) => { void kv.set('language', preferred) })
    root.render(<StrictMode><ErrorBoundary fallback={<AppErrorFallback />}><App services={services} /></ErrorBoundary></StrictMode>)
  } catch (error) {
    renderStartError(error)
  }
}
void languageReady.then(() => start())

if (import.meta.env.PROD && !import.meta.env.VITE_NATIVE_BUILD && !isNative() && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js').catch((error) => console.warn('Offline shell unavailable', error))
}
