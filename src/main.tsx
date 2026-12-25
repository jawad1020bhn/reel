import { createRoot } from 'react-dom/client'

import './styles.css'
import { App } from './App'
import { applyPerfMode } from './lib/perf'
import { ErrorBoundary } from './shell/ErrorBoundary'
import { handOffBootSplash } from './shell/splash'

/* Before the first paint: a small device gets the flat material from the start,
   not after a re-render. */
applyPerfMode()

const container = document.getElementById('root')
if (!container) throw new Error('#root is missing from index.html')

/* The boundary sits above the gate and the store, so a failure anywhere still
   paints something readable — and the splash is handed over by the boot itself,
   never by a screen that the passcode may keep from mounting. */
createRoot(container).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
)

handOffBootSplash()
