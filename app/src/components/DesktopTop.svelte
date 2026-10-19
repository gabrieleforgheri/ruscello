<script lang="ts">
	import { nav, selectTab, top, hist } from '../lib/router.svelte.ts'
	import { menu, openMenu, closeMenu } from '../lib/menu.svelte.ts'
	import { go, type Route } from '../lib/router.svelte.ts'
	import { me } from '../lib/me.svelte.ts'
	import { isPrivate, setPrivate } from '../lib/private.svelte.ts'
	import { hasNews } from '../lib/news.svelte.ts'
	import { install, promptInstall, macSafari } from '../lib/install.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import InstallSheet from './InstallSheet.svelte'
	import { t } from '../lib/i18n.ts'
	import { query, searchRecents, openRecent, type Recent } from '../pages/Search.svelte'
	import Cover from './Cover.svelte'
	import Icon from './Icon.svelte'
	import Avatar from './Avatar.svelte'

	/* La barra in alto sul computer, come Spotify desktop: il logo, al centro
	 * Home e il campo di ricerca, a destra "Installa l'app" (solo se il
	 * browser lo permette) e l'avatar, che apre la tendina con le voci del
	 * menu laterale del telefono. Entrando nel campo si apre sotto la tendina
	 * delle ricerche recenti; scrivendo si passa ai risultati, nella scheda
	 * Cerca; i generi si sfogliano col bottone a destra del campo. La tendina
	 * dell'avatar e' uno strato come gli altri (pushOverlay): Esc e il tasto
	 * indietro la chiudono. */
	const PAGES: [string, Route][] = [
		[t('Statistiche di ascolto'), { name: 'stats' }],
		[t('Contenuti scaricati'), { name: 'downloads' }],
		[t('Impostazioni e privacy'), { name: 'settings' }]
	]
	const LINKS: [string, string][] = [
		[t('Password per le app'), 'https://yrb4g.com/account/musica'],
		[t('Il tuo account yG'), 'https://yrb4g.com/account']
	]
	const atHome = $derived(nav.tab === 'home' && top('home').route.name === 'home')
	let input: HTMLInputElement

	function toSearch() {
		if (nav.tab !== 'search') selectTab('search')
		if (top('search').route.name !== 'search') selectTab('search')
	}
	let focused = $state(false)
	const dropdown = $derived(focused && !query.q.trim() && searchRecents.items.length > 0)
	const pick = (item: Recent) => {
		input.blur()
		openRecent(item)
	}
	const cover = (r: Recent) => (r.kind === 'artist' ? (r.value.artistImageUrl ? undefined : r.value.id) : r.value.coverArt)
	const sub = (r: Recent) => (r.kind === 'artist' ? t('Artista') : r.kind === 'album' ? t('Album • {0}', r.value.artist ?? '') : t('Brano • {0}', r.value.artist ?? ''))
	import { signOut } from '../lib/prefetch.ts'
</script>

<header class="topbar">
	<button class="logo" onclick={() => selectTab('home')} title="yG Music"><img src="/brand/logo.png" alt="yG Music" width="32" height="32" /></button>
	<button class="arrow" disabled={!hist.back} onclick={() => history.back()} title={t('Indietro')}><Icon name="back" size={18} weight={2.2} /></button>
	<button class="arrow" disabled={!hist.forward} onclick={() => history.forward()} title={t('Avanti')}><Icon name="right" size={18} weight={2.2} /></button>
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
				onfocus={() => (focused = true)}
				onblur={() => (focused = false)}
				oninput={toSearch}
				onkeydown={(e) => (e.key === 'Enter' || e.key === 'Escape') && input.blur()}
			/>
			{#if query.q}<button class="clear" onclick={() => { query.q = ''; input.focus() }} title={t('Cancella')}><Icon name="close" size={16} weight={2.4} /></button>{/if}
			<span class="sep"></span>
			<button class="browse" class:on={nav.tab === 'search' && !query.q.trim()} onclick={() => { query.q = ''; toSearch() }} title={t('Sfoglia')}><Icon name="browse" size={22} weight={1.8} /></button>
			{#if dropdown}
				<div class="recents" role="listbox">
					<p class="rh">{t('Ricerche recenti')}</p>
					{#each searchRecents.items.slice(0, 8) as r (r.value.id)}
						<button class="rrow" onmousedown={(e) => e.preventDefault()} onclick={() => pick(r)}>
							<span class="rart" class:round={r.kind === 'artist'}><Cover id={cover(r)} src={r.kind === 'artist' ? r.value.artistImageUrl : undefined} size={120} round={r.kind === 'artist'} /></span>
							<span class="rtext"><span class="ellipsis">{r.kind === 'song' ? r.value.title : r.value.name}</span><span class="ellipsis rsub">{sub(r)}</span></span>
						</button>
					{/each}
				</div>
			{/if}
		</label>
	</div>
	{#if install.prompt || macSafari}
		<button class="install" onclick={() => (install.prompt ? promptInstall() : openSheet(InstallSheet, {}))}><Icon name="download" size={18} weight={2} />{t("Installa l'app")}</button>
	{/if}
	<button class="bell" class:on={nav.tab === 'home' && top('home').route.name === 'news'} onclick={() => go({ name: 'news' })} title={t('Novità')}><Icon name="bell" size={20} weight={1.8} />{#if hasNews()}<i class="dot"></i>{/if}</button>
	<div class="account">
		<button class="me" class:open={menu.open} onclick={() => (menu.open ? closeMenu() : openMenu())} title={me.name} aria-expanded={menu.open} aria-haspopup="menu"><Avatar name={me.name} avatar={me.avatar} size={32} /></button>
		{#if menu.open}
			<button class="veil" onclick={closeMenu} aria-label={t('Chiudi')} tabindex="-1"></button>
			<div class="menu" role="menu">
				<p class="who ellipsis">{me.name}</p>
				{#each PAGES as [label, route]}
					<button class="item" role="menuitem" onclick={() => go(route)}>{label}</button>
				{/each}
				<button class="item" role="menuitemcheckbox" aria-checked={isPrivate()} onclick={() => (setPrivate(!isPrivate()), closeMenu())}>{t('Sessione privata')}{#if isPrivate()}<Icon name="check" size={16} weight={2.4} />{/if}</button>
				{#each LINKS as [label, href]}
					<a class="item" role="menuitem" {href} target="_blank" rel="noopener" onclick={closeMenu}>{label}<Icon name="external" size={16} weight={2} /></a>
				{/each}
				<hr />
				<a class="item" role="menuitem" href="/auth/logout" onclick={signOut}>{t('Esci')}</a>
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
	.arrow { width: 32px; height: 32px; border-radius: 50%; background: rgb(0 0 0 / 0.7); color: var(--text); display: grid; place-items: center; flex: none; }
	.arrow:disabled { opacity: 0.4; cursor: not-allowed; }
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
	.sep { width: 1px; height: 24px; background: rgb(255 255 255 / 0.2); flex: none; }
	.browse { color: var(--text-2); display: grid; place-items: center; flex: none; }
	.browse:hover, .browse.on { color: var(--text); }
	.field { position: relative; }
	/* le ricerche recenti, sotto il campo, come la tendina di Spotify */
	.recents { position: absolute; top: calc(100% + 6px); left: 0; right: 0; z-index: 3; padding: 12px 8px 8px; border-radius: 8px; background: #282828; box-shadow: 0 16px 24px rgb(0 0 0 / 0.3); cursor: default; }
	.rh { padding: 0 8px 8px; font-size: 16px; font-weight: 700; color: var(--text); }
	.rrow { width: 100%; display: flex; align-items: center; gap: 12px; padding: 6px 8px; border-radius: 4px; text-align: left; }
	.rrow:hover { background: rgb(255 255 255 / 0.08); }
	.rart { width: 48px; flex: none; border-radius: 4px; overflow: hidden; }
	.rart.round { border-radius: 50%; }
	.rtext { min-width: 0; display: flex; flex-direction: column; font-size: 15px; color: var(--text); }
	.rsub { font-size: 13px; color: var(--text-2); }
	.clear:hover { color: var(--text); }
	.install { display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 12px; margin-right: 8px; font-size: 14px; font-weight: 700; color: var(--text-2); white-space: nowrap; flex: none; }
	.install:hover { color: var(--text); transform: scale(1.04); }
	.account { position: relative; flex: none; }
	.bell { position: relative; width: 40px; height: 40px; display: grid; place-items: center; color: var(--text-2); flex: none; margin-right: 4px; }
	.bell:hover, .bell.on { color: var(--text); transform: scale(1.04); }
	.bell .dot { position: absolute; top: 8px; right: 9px; width: 8px; height: 8px; border-radius: 50%; background: #1e5bff; box-shadow: 0 0 0 2px #000; }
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
