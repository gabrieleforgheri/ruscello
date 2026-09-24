<script lang="ts">
	import { untrack } from 'svelte'
	import { api, getPlaylist, type Song } from '../lib/subsonic.ts'
	import { library } from '../lib/library.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { closeSheet } from '../lib/sheet.svelte.ts'
	import { toast } from '../lib/toast.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Cover from './Cover.svelte'
	import Icon from './Icon.svelte'
	import NamePrompt from './NamePrompt.svelte'

	/* "Aggiungi alla playlist" di Spotify: brani che ti piacciono e le proprie
	 * playlist, ognuna con la spunta se il brano c'e' gia'. Si cambia quanto si
	 * vuole, poi "Fatto" applica e "Annulla" lascia tutto com'era. */
	let { song }: { song: Song } = $props()
	const mine = $derived(library.playlists.filter((p) => !p.id.startsWith('dp-')))
	let find = $state('')
	const shown = $derived(mine.filter((p) => p.name.toLowerCase().includes(find.trim().toLowerCase())))

	// dove il brano c'e' adesso (le posizioni servono per toglierlo) e dove lo si vuole
	let where = $state(new Map<string, number[]>())
	// una fotografia all'apertura: poi cambia solo qui, finche' non si preme Fatto
	let liked = $state(untrack(() => library.has(song.id)))
	let want = $state(new Set<string>())
	let loaded = $state(false)
	Promise.all(
		untrack(() => mine).map(async (p) => {
			const entries = (await getPlaylist(p.id).catch(() => undefined))?.entry ?? []
			return [p.id, entries.flatMap((e, i) => (e.id === song.id ? [i] : []))] as const
		})
	).then((rows) => {
		where = new Map(rows.filter(([, at]) => at.length))
		want = new Set(where.keys())
		loaded = true
	})
	const changed = $derived(liked !== library.has(song.id) || [...mine].some((p) => want.has(p.id) !== where.has(p.id)))
	const toggle = (id: string) => {
		const next = new Set(want)
		if (!next.delete(id)) next.add(id)
		want = next
	}

	async function done() {
		const jobs: Promise<unknown>[] = []
		if (liked !== library.has(song.id)) jobs.push(library.toggle({ kind: 'song', value: song }))
		for (const p of mine) {
			if (want.has(p.id) && !where.has(p.id)) jobs.push(api('updatePlaylist', { playlistId: p.id, songIdToAdd: song.id }))
			if (!want.has(p.id) && where.has(p.id)) jobs.push(api('updatePlaylist', { playlistId: p.id, songIndexToRemove: where.get(p.id)! }))
		}
		closeSheet()
		const ok = await Promise.all(jobs).then(() => true, () => false)
		if (!ok) toast(t('Non è stato possibile salvare'))
		library.refreshPlaylists()
	}

	function create() {
		openSheet(NamePrompt, {
			title: t('Dai un nome alla playlist'),
			initial: t('La mia playlist n. {0}', mine.length + 1),
			confirm: t('Crea'),
			onsave: async (name: string) => {
				await api('createPlaylist', { name, songId: song.id })
				toast(t('Aggiunto a {0}', name))
				await library.refreshPlaylists()
				closeSheet()
				setTimeout(closeSheet, 300)
			}
		})
	}
</script>

<div class="sheet-head"><h3>{t('Aggiungi alla playlist')}</h3></div>
<label class="find">
	<Icon name="search" size={16} weight={2.4} />
	<input bind:value={find} type="search" placeholder={t('Trova una playlist')} autocomplete="off" spellcheck="false" />
</label>
<div class="list">
	<button class="row" onclick={create}><span class="art plus"><Icon name="plus" size={20} /></span><span class="name">{t('Nuova playlist')}</span></button>
	<hr />
	{#if !find.trim()}
		<button class="row" onclick={() => (liked = !liked)}>
			<span class="art liked"><Icon name="heart-fill" size={16} /></span>
			<span class="name ellipsis">{t('Brani che ti piacciono')}</span>
			<span class="state" class:on={liked}><Icon name={liked ? 'saved-circle' : 'add-circle'} size={22} weight={1.6} /></span>
		</button>
	{/if}
	{#each shown as p (p.id)}
		<button class="row" onclick={() => toggle(p.id)} disabled={!loaded}>
			<span class="art"><Cover id={p.coverArt} size={120} placeholder="playlist" /></span>
			<span class="name ellipsis">{p.name}</span>
			<span class="state" class:on={want.has(p.id)}><Icon name={want.has(p.id) ? 'saved-circle' : 'add-circle'} size={22} weight={1.6} /></span>
		</button>
	{/each}
</div>
<div class="foot">
	<button class="cancel" onclick={closeSheet}>{t('Annulla')}</button>
	{#if changed}<button class="done press-soft" onclick={done}>{t('Fatto')}</button>{/if}
</div>

<style>
	.sheet-head { padding: 6px 20px 10px; }
	h3 { font-size: 15px; font-weight: 700; color: var(--text-2); }
	.find { display: flex; align-items: center; gap: 8px; margin: 0 16px 8px; height: 36px; padding: 0 10px; border-radius: 4px; background: var(--surface-highlight); color: var(--text-2); }
	.find input { flex: 1; min-width: 0; background: none; border: 0; outline: none; color: var(--text); font: inherit; font-size: 14px; user-select: text; -webkit-user-select: text; }
	.find input::-webkit-search-cancel-button { display: none; }
	.list { overflow-y: auto; padding: 4px 0; flex: 1; min-height: 0; }
	.row { width: 100%; display: flex; align-items: center; gap: 12px; padding: 6px 16px; text-align: left; }
	.row:hover:not(:disabled) { background: rgb(255 255 255 / 0.06); }
	.art { width: 40px; flex: none; border-radius: 4px; overflow: hidden; }
	.plus, .liked { aspect-ratio: 1; display: grid; place-items: center; }
	.liked { background: linear-gradient(135deg, #450af5, #8e8ee5 60%, #c4efd9); }
	.name { flex: 1; min-width: 0; font-size: 15px; }
	.state { color: var(--text-2); }
	.state.on { color: var(--accent); }
	hr { border: 0; border-top: 1px solid var(--divider); margin: 4px 16px; }
	.foot { display: flex; justify-content: flex-end; align-items: center; gap: 16px; padding: 12px 16px calc(12px + var(--safe-bottom)); }
	.cancel { font-size: 14px; font-weight: 700; color: var(--text-2); }
	.cancel:hover { color: var(--text); }
	.done { font-size: 14px; font-weight: 700; background: var(--accent-bright); color: #000; padding: 10px 24px; border-radius: 999px; }
</style>
