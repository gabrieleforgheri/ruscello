<script lang="ts">
	import { nav, selectTab, top } from '../lib/router.svelte.ts'
	import { menu, openMenu, closeMenu } from '../lib/menu.svelte.ts'
	import { go, type Route } from '../lib/router.svelte.ts'
	import { me } from '../lib/me.svelte.ts'
	import { install, promptInstall } from '../lib/install.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import { query } from '../pages/Search.svelte'
	import Icon from './Icon.svelte'
	import Avatar from './Avatar.svelte'

	/* La barra in alto sul computer, come Spotify desktop: il logo, al centro
	 * Home e il campo di ricerca, a destra "Installa l'app" (solo se il
	 * browser lo permette) e l'avatar, che apre la tendina con le voci del
	 * menu laterale del telefono. Scrivere o entrare nel campo porta alla
	 * scheda Cerca, alla sua radice. La tendina e' uno strato come gli altri
	 * (pushOverlay): Esc e il tasto indietro la chiudono. */
	const PAGES: [string, Route][] = [
		[t('Statistiche di ascolto'), { name: 'stats' }],
		[t('Contenuti scaricati'), { name: 'downloads' }],
		[t('Impostazioni e privacy'), { name: 'settings' }]
	]
	const LINKS: [string, string][] = [
		[t('Password per le app'), 'https://yrb4g.com/account/musica'],
		[t('Area personale di yrb4g.com'), 'https://yrb4g.com/account']
	]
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
	{#if install.prompt}
		<button class="install" onclick={promptInstall}><Icon name="download" size={18} weight={2} />{t("Installa l'app")}</button>
	{/if}
	<div class="account">
		<button class="me" class:open={menu.open} onclick={() => (menu.open ? closeMenu() : openMenu())} title={me.name} aria-expanded={menu.open} aria-haspopup="menu"><Avatar name={me.name} size={32} /></button>
		{#if menu.open}
			<button class="veil" onclick={closeMenu} aria-label={t('Chiudi')} tabindex="-1"></button>
			<div class="menu" role="menu">
				<p class="who ellipsis">{me.name}</p>
				{#each PAGES as [label, route]}
					<button class="item" role="menuitem" onclick={() => go(route)}>{label}</button>
				{/each}
				{#each LINKS as [label, href]}
					<a class="item" role="menuitem" {href} target="_blank" rel="noopener" onclick={closeMenu}>{label}<Icon name="external" size={16} weight={2} /></a>
				{/each}
				<hr />
				<a class="item" role="menuitem" href="/auth/logout">{t('Esci')}</a>
				<a class="credit" href="https://github.com/fredric27/navify" target="_blank" rel="noopener" onclick={closeMenu}>{t('Powered by Navify')} · GitHub</a>
			</div>
		{/if}
	</div>
</header>

<style>
	/* sopra le pagine (le loro pile hanno z-index) e la barra dei comandi, cosi' il velo della tendina copre tutto */
	.topbar { position: relative; z-index: 30; display: flex; align-items: center; gap: 8px; height: 64px; padding: 0 8px; }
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
	.install { display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 12px; margin-right: 8px; font-size: 14px; font-weight: 700; color: var(--text-2); white-space: nowrap; flex: none; }
	.install:hover { color: var(--text); transform: scale(1.04); }
	.account { position: relative; flex: none; }
	.me { position: relative; z-index: 2; width: 48px; height: 48px; border-radius: 50%; background: #1f1f1f; display: grid; place-items: center; }
	.me:hover, .me.open { transform: scale(1.04); }
	/* la tendina, come quella dell'account di Spotify: solo testo, la freccia
	   sulle voci che aprono yrb4g.com in un'altra scheda */
	.veil { position: fixed; inset: 0; z-index: 1; cursor: default; }
	.menu { position: absolute; top: calc(100% + 8px); right: 0; z-index: 2; width: 280px; padding: 4px; border-radius: 6px; background: #282828; box-shadow: 0 16px 24px rgb(0 0 0 / 0.3), 0 6px 8px rgb(0 0 0 / 0.2); animation: pop 0.12s var(--ease); }
	@keyframes pop { from { opacity: 0; transform: translateY(-4px); } }
	.who { padding: 10px 12px 8px; font-size: 12px; font-weight: 700; color: var(--text-2); }
	.item { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 12px; height: 40px; padding: 0 8px 0 12px; border-radius: 2px; font-size: 14px; color: rgb(255 255 255 / 0.9); text-align: left; text-decoration: none; }
	.item:hover, .item:focus-visible { background: #3e3e3e; color: var(--text); outline: none; }
	hr { border: 0; border-top: 1px solid rgb(255 255 255 / 0.1); margin: 4px 0; }
	.credit { display: block; padding: 10px 12px 8px; font-size: 11px; color: var(--text-2); text-decoration: none; }
	.credit:hover { color: var(--text); text-decoration: underline; }
</style>
