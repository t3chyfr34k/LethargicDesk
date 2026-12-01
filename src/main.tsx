import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import './styles.css'
import { reportClientEvent } from './lib/client-device'

window.addEventListener('error', event => reportClientEvent('client.error', event.error instanceof Error ? event.error.name : 'Error'))
window.addEventListener('unhandledrejection', event => reportClientEvent('client.unhandled_rejection', event.reason instanceof Error ? event.reason.name : 'UnhandledRejection'))

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
