import { createRoot } from 'react-dom/client'
import { BugReporterButton, BugReporterHost, type BugReporterConfig } from '../../../dist/react.js'

declare global {
  interface Window {
    E2E_CONFIG: BugReporterConfig
    E2E_FEEDBACK: unknown[]
  }
}

window.E2E_FEEDBACK = []
const config: BugReporterConfig = { ...window.E2E_CONFIG, onFeedback: feedback => window.E2E_FEEDBACK.push(feedback) }

createRoot(document.getElementById('app')!).render(
  <main>
    <h1>React demo</h1>
    <BugReporterButton channel="design">Report design bug</BugReporterButton>
    <BugReporterHost config={config} />
  </main>,
)
