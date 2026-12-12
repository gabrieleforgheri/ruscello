import { mount } from 'svelte'
import './app.css'
import Guest from './pages/JamGuest.svelte'

/* The page of a Jam link opened without a Ruscello account (src/jam.ts guestRouter): in person
 * only, no audio. Separate from the app, which needs a session for everything. */
mount(Guest, { target: document.getElementById('app')! })
