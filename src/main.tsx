import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { handleScopeBack } from './lib/scopeNavigation'

// Window history listeners run in registration order, even with capture.
// A pending review must get a chance to cancel Back before BrowserRouter.
window.addEventListener('popstate', handleScopeBack, true)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
