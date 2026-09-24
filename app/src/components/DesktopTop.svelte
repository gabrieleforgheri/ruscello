<script lang="ts">
	import { nav, selectTab, top } from '../lib/router.svelte.ts'
	import { openMenu } from '../lib/menu.svelte.ts'
	import { me } from '../lib/me.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import { query } from '../pages/Search.svelte'
	import Icon from './Icon.svelte'
	import Avatar from './Avatar.svelte'

	/* La barra in alto sul computer, come Spotify desktop: il logo, al centro
	 * Home e il campo di ricerca, a destra il profilo (il menu laterale).
	 * Scrivere o entrare nel campo porta alla scheda Cerca, alla sua radice. */
	const atHome = $derived(nav.tab === 'home' && top('home').route.name === 'home')
	let input: HTMLInputElement

	function toSearch() {
		if (nav.tab !== 'search') selectTab('search')
		if (top('search').route.name !== 'search') selectTab('search')
	}
</script>

<header class="topbar">
	<button class="logo" onclick={() => selectTab('home')} title="yG Music"><img src="/brand/logo.png" alt="yG Music" width="32" height="32" /></button>
	<div class="mid">
		<button class="home" class:on={atHome} onclick={() => selectTab('home')} title={t('Home')}><Icon name={atHome ? 'home-fill' : 'home'} size={22} /></button>
		<label class="field">
			<Icon name="search" size={22} weight={2} />
			<input
				bind:this={input}
				bind:value={query.q}
				type="search"
				placeholder={t('Cosa vuoi ascoltare?')}
				autocomplete="off"
				spellcheck="false"
				onfocus={toSearch}
				oninput={toSearch}
				onkeydown={(e) => e.key === 'Enter' && input.blur()}
			/>
			{#if query.q}<button class="clear" onclick={() => { query.q = ''; input.focus() }} title={t('Cancella')}><Icon name="close" size={16} weight={2.4} /></button>{/if}
		</label>
	</div>
	<button class="me" onclick={openMenu} title={t('Profilo e impostazioni')}><Avatar name={me.name} size={32} /></button>
</header>

<style>
	.topbar { display: flex; align-items: center; gap: 8px; height: 64px; padding: 0 8px; }
	.logo { width: 48px; height: 48px; display: grid; place-items: center; flex: none; }
	.logo img { width: 32px; height: 32px; }
	.mid { flex: 1; display: flex; align-items: center; justify-content: center; gap: 8px; min-width: 0; }
	.home { width: 48px; height: 48px; border-radius: 50%; background: #1f1f1f; color: var(--text-2); display: grid; place-items: center; flex: none; transition: transform 0.1s; }
	.home:hover { color: var(--text); transform: scale(1.04); background: #2a2a2a; }
	.home.on { color: var(--text); }
	.field { flex: 0 1 474px; min-width: 0; display: flex; align-items: center; gap: 10px; height: 48px; padding: 0 14px; border-radius: 999px; background: #1f1f1f; color: var(--text-2); cursor: text; box-shadow: inset 0 0 0 1px transparent; transition: box-shadow 0.15s, background 0.15s; }
	.field:hover { background: #2a2a2a; box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.1); }
	.field:focus-within { box-shadow: inset 0 0 0 2px #fff; color: var(--text); }
	.field input { flex: 1; min-width: 0; background: none; border: 0; outline: none; color: var(--text); font: inherit; font-size: 16px; user-select: text; -webkit-user-select: text; }
	.field input::placeholder { color: var(--text-2); }
	.field input::-webkit-search-cancel-button { display: none; }
	.field :focus-visible { outline: none; }
	.clear { color: var(--text-2); display: grid; place-items: center; }
	.clear:hover { color: var(--text); }
	.me { width: 48px; height: 48px; border-radius: 50%; background: #1f1f1f; display: grid; place-items: center; flex: none; }
	.me:hover { transform: scale(1.04); }
</style>
