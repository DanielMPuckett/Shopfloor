import './index.css'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { applyMotion } from './lib/motion'

applyMotion()

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
