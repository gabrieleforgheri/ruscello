import { mount } from 'svelte'
import './app.css'
import App from './App.svelte'
import { fixBottomBand } from './lib/statusbar.svelte.ts'

mount(App, { target: document.getElementById('app')! })

fixBottomBand()
addEventListener('resize', fixBottomBand)

// l'app senza rete e i brani scaricati passano dal service worker (sw.js)
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' }).catch(() => {})
