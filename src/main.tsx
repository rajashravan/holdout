import '@fontsource/inter/400.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/800.css'
import '@fontsource/inter/900.css'
import './styles.css'
import { createRoot } from 'react-dom/client'
import { App } from './App'

createRoot(document.getElementById('root')!).render(<App />)

// Lets the home-screen web app open offline (browser build only).
if (import.meta.env.PROD && location.protocol.startsWith('http') && 'serviceWorker' in navigator)
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}))

// The desktop app's window has its traffic lights inset over the page; leave room for them.
if (navigator.userAgent.includes('Electron')) document.documentElement.classList.add('desktop')
