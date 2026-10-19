<script lang="ts">
	import { nav, selectTab, go, type Tab } from '../lib/router.svelte.ts'
	import { library } from '../lib/library.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { openMenu } from '../lib/menu.svelte.ts'
	import { me } from '../lib/me.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Icon, { type IconName } from './Icon.svelte'
	import Cover from './Cover.svelte'
	import Avatar from './Avatar.svelte'
	import CreateSheet from './CreateSheet.svelte'

	/* Sul tablet la barra in basso diventa una colonna a sinistra, come
	 * Spotify su iPad: le tre schede e sotto la libreria, sempre a portata. */
	const TABS: [Tab, string, IconName, IconName][] = [
		['home', t('Home'), 'home', 'home-fill'],
		['search', t('Cerca'), 'search', 'search'],
		['library', t('La tua libreria'), 'library', 'library-fill']
	]
</script>

<aside class="side">
	<button class="me" onclick={openMenu}><Avatar name={me.name} avatar={me.avatar} size={30} /><span class="ellipsis">{me.name}</span></button>
	{#each TABS as [tab, label, icon, iconOn]}
		<button class="tab" class:on={nav.tab === tab} onclick={() => selectTab(tab)}>
			<Icon name={nav.tab === tab ? iconOn : icon} size={24} weight={nav.tab === tab ? 2.6 : 1.8} />{label}
		</button>
	{/each}
	<div class="lib-head">
		<span>{t('Playlist')}</span>
		<button onclick={() => openSheet(CreateSheet, {})} aria-label={t('Crea')}><Icon name="plus" size={18} /></button>
	</div>
	<div class="lib">
		<button class="item" onclick={() => go({ name: 'liked' })}>
			<span class="liked"><Icon name="heart-fill" size={14} /></span><span class="ellipsis">{t('Brani che ti piacciono')}</span>
		</button>
		{#each library.playlists as p (p.id)}
			<button class="item" onclick={() => go({ name: 'playlist', id: p.id })}>
				<span class="art"><Cover id={p.coverArt} size={80} placeholder="playlist" /></span><span class="ellipsis">{p.name}</span>
			</button>
		{/each}
	</div>
</aside>

<style>
	.side { display: flex; flex-direction: column; gap: 2px; width: 280px; flex: none; padding: calc(var(--safe-top) + 12px) 12px calc(var(--dock-h) + 12px); background: #000; overflow: hidden; }
	.me { display: flex; align-items: center; gap: 10px; padding: 8px; margin-bottom: 8px; font-size: 14px; font-weight: 700; min-width: 0; }
	.tab { display: flex; align-items: center; gap: 16px; padding: 10px 8px; font-size: 15px; font-weight: 700; color: var(--text-2); border-radius: 6px; }
	.tab.on { color: var(--text); }
	.tab:hover { color: var(--text); }
	.lib-head { display: flex; justify-content: space-between; align-items: center; padding: 20px 8px 8px; font-size: 13px; font-weight: 700; color: var(--text-2); }
	.lib { flex: 1; overflow-y: auto; }
	.item { width: 100%; display: flex; align-items: center; gap: 10px; padding: 6px 8px; font-size: 14px; text-align: left; border-radius: 6px; min-width: 0; }
	.item:hover { background: rgb(255 255 255 / 0.06); }
	.art, .liked { width: 36px; flex: none; border-radius: 4px; overflow: hidden; }
	.liked { aspect-ratio: 1; display: grid; place-items: center; background: linear-gradient(135deg, #450af5, #c4efd9); }
</style>
