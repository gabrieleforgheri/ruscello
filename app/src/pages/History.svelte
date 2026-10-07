<script lang="ts">
	import type { Song } from '../lib/subsonic.ts'
	import { player } from '../lib/player.svelte.ts'
	import { Selection } from '../lib/selection.svelte.ts'
	import { t, lang } from '../lib/i18n.ts'
	import TopBar from '../components/TopBar.svelte'
	import SongRow from '../components/SongRow.svelte'
	import Failed from '../components/Failed.svelte'

	/* "Recently played", like Spotify's: the songs heard on every device (server listens,
	 * /app/api/ascoltati), newest first, under Today, Yesterday or the date. A play counts
	 * after half the song, so the one playing now appears a little later. */
	let { scrollY }: { scrollY: number } = $props()
	let items = $state<{ at: number; song: Song }[]>()
	let error = $state(false)

	async function load() {
		error = false
		try {
			const r = await fetch('/app/api/ascoltati', { credentials: 'same-origin' })
			if (!r.ok) throw new Error(String(r.status))
			items = await r.json()
		} catch {
			error = true
		}
	}
	load()

	const songs = $derived(items?.map((x) => x.song) ?? [])
	const sel = new Selection(() => songs)
	const context = { kind: 'queue' as const, title: t('Ascoltati di recente') }
	const dayOf = (at: number) => new Date(at).toDateString()
	function dayLabel(at: number) {
		const d = new Date(at)
		const today = new Date()
		const yesterday = new Date(Date.now() - 86_400_000)
		if (d.toDateString() === today.toDateString()) return t('Oggi')
		if (d.toDateString() === yesterday.toDateString()) return t('Ieri')
		return d.toLocaleDateString(lang === 'it' ? 'it-IT' : 'en-US', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== today.getFullYear() && { year: 'numeric' }) })
	}
	const progress = $derived(Math.min(1, Math.max(0, (scrollY - 40) / 60)))
</script>

<TopBar title={t('Ascoltati di recente')} {progress} />
<div class="head"><h1>{t('Ascoltati di recente')}</h1></div>
{#if error}
	<Failed onretry={load} />
{:else if !items}
	<div class="loading"><span class="spinner"></span></div>
{:else if !items.length}
	<div class="empty"><p class="title">{t('Non hai ancora ascoltato niente')}</p><p>{t('Un brano compare qui dopo metà ascolto.')}</p></div>
{:else}
	{#each items as item, i (item.at + item.song.id)}
		{#if i === 0 || dayOf(item.at) !== dayOf(items[i - 1]!.at)}<h2>{dayLabel(item.at)}</h2>{/if}
		<SongRow song={item.song} onplay={() => player.playList(songs, i, context)} select={sel.row(i)} />
	{/each}
{/if}

<style>
	.head { padding-top: calc(var(--safe-top) + 60px); }
	h1 { font-size: 24px; font-weight: 700; padding: 0 var(--pad) 8px; }
	h2 { font-size: 16px; font-weight: 700; padding: 20px var(--pad) 8px; }
	h2::first-letter { text-transform: uppercase; }
	.loading { display: grid; place-items: center; padding: 48px; }
	.empty { padding: 48px 32px; text-align: center; font-size: 14px; color: var(--text-2); }
	.empty .title { font-size: 18px; font-weight: 700; color: var(--text); margin-bottom: 6px; }
</style>
