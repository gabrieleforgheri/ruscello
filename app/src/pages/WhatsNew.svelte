<script lang="ts">
	import { news, loadNews, markSeen } from '../lib/news.svelte.ts'
	import { releaseGroup } from '../lib/subsonic.ts'
	import { go } from '../lib/router.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { t, lang } from '../lib/i18n.ts'
	import TopBar from '../components/TopBar.svelte'
	import Cover from '../components/Cover.svelte'
	import CollectionActions from '../components/CollectionActions.svelte'

	/* "What's New", like Spotify: the latest releases of the artists you follow. */
	let { scrollY }: { scrollY: number } = $props()
	loadNews().then(markSeen)
	const TYPE = { album: t('Album'), single: t('Singolo'), compilation: t('Compilation|tipo') }
	const when = (d?: { year?: number; month?: number; day?: number }) =>
		d?.year && d.month && d.day ? new Date(Date.UTC(d.year, d.month - 1, d.day)).toLocaleDateString(lang === 'it' ? 'it-IT' : 'en-US', { day: 'numeric', month: 'long', timeZone: 'UTC' }) : ''
	const progress = $derived(Math.min(1, Math.max(0, (scrollY - 40) / 60)))
</script>

<TopBar title={t('Novità')} {progress} />
<div class="head">
	<h1>{t('Novità')}</h1>
	<p class="sub">{t('Le ultime uscite degli artisti che segui.')}</p>
</div>
{#if news.loaded && !news.albums.length}
	<div class="empty"><p class="title">{t('Niente di nuovo per ora')}</p><p>{t('Segui degli artisti: quando esce qualcosa di loro lo trovi qui.')}</p></div>
{:else if !news.loaded}
	<div class="loading"><span class="spinner"></span></div>
{/if}
{#each news.albums as a (a.id)}
	<button class="row" onclick={() => go({ name: 'album', id: a.id })} oncontextmenu={(e) => (e.preventDefault(), openSheet(CollectionActions, { target: { kind: 'album', value: a } }))}>
		<div class="art"><Cover id={a.coverArt} size={160} /></div>
		<div class="text">
			<p class="name ellipsis">{a.name}</p>
			<p class="by ellipsis">{a.artist}</p>
			<p class="meta">{TYPE[releaseGroup(a)]} • {when(a.releaseDate)}</p>
		</div>
	</button>
{/each}

<style>
	.head { padding: calc(var(--safe-top) + 60px) var(--pad) 12px; }
	h1 { font-size: 24px; font-weight: 700; }
	.sub { font-size: 13px; color: var(--text-2); margin-top: 4px; }
	.row { width: 100%; display: flex; align-items: center; gap: 14px; padding: 8px var(--pad); text-align: left; }
	.row:hover { background: rgb(255 255 255 / 0.06); }
	.art { width: 72px; flex: none; border-radius: 4px; overflow: hidden; }
	.text { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
	.name { font-size: 16px; font-weight: 600; }
	.by, .meta { font-size: 13px; color: var(--text-2); }
	.loading { display: grid; place-items: center; padding: 48px; }
	.empty { padding: 48px 32px; text-align: center; font-size: 14px; color: var(--text-2); }
	.empty .title { font-size: 18px; font-weight: 700; color: var(--text); margin-bottom: 6px; }
</style>
