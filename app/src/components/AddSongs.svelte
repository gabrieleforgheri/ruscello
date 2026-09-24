<script lang="ts">
	import { api, search, type Playlist, type Song } from '../lib/subsonic.ts'
	import { library } from '../lib/library.svelte.ts'
	import { toast } from '../lib/toast.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Cover from './Cover.svelte'
	import Icon from './Icon.svelte'

	/* "Aggiungi" in una playlist: cerca un brano e toccalo. Senza ricerca
	 * propone i brani che ti piacciono. */
	let { playlist, onadded }: { playlist: Playlist; onadded: () => void } = $props()
	let q = $state('')
	let results = $state<Song[]>([])
	// svelte-ignore state_referenced_locally
	let added = $state(new Set<string>((playlist.entry ?? []).map((s) => s.id)))
	let timer: ReturnType<typeof setTimeout>

	$effect(() => {
		const query = q.trim()
		clearTimeout(timer)
		if (!query) return void (results = [])
		timer = setTimeout(() => search(query, 20).then((r) => query === q.trim() && (results = r.song)), 250)
	})

	async function add(song: Song) {
		added = new Set([...added, song.id])
		try {
			await api('updatePlaylist', { playlistId: playlist.id, songIdToAdd: song.id })
			toast(t('Aggiunto a {0}', playlist.name))
			onadded()
			library.refreshPlaylists()
		} catch {
			added.delete(song.id)
			added = new Set(added)
			toast(t('Non è stato possibile salvare'))
		}
	}
	const list = $derived(q.trim() ? results : library.songs)
</script>

<div class="add">
	<div class="sheet-head">
		<h3>{t('Aggiungi a questa playlist')}</h3>
		<label class="field"><Icon name="search" size={18} /><input bind:value={q} placeholder={t('Cerca')} type="search" enterkeyhint="search" /></label>
		{#if !q.trim()}<p class="hint">{t('Brani che ti piacciono')}</p>{/if}
	</div>
	<div class="list">
		{#each list as song (song.id)}
			<div class="row">
				<div class="art"><Cover id={song.coverArt} size={120} /></div>
				<div class="text"><p class="ellipsis">{song.title}</p><p class="sub ellipsis">{song.artist}</p></div>
				<button class="state" class:on={added.has(song.id)} disabled={added.has(song.id)} onclick={() => add(song)} aria-label={t('Aggiungi {0}', song.title)}>
					<Icon name={added.has(song.id) ? 'saved-circle' : 'add-circle'} size={24} weight={1.6} />
				</button>
			</div>
		{/each}
	</div>
</div>

<style>
	.add { display: flex; flex-direction: column; height: 82vh; }
	.sheet-head { padding: 4px 16px 8px; }
	h3 { font-size: 16px; font-weight: 700; text-align: center; margin-bottom: 12px; }
	.field { display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px; border-radius: 6px; background: #fff; color: #000; }
	.field input { flex: 1; min-width: 0; background: none; border: 0; outline: none; font: inherit; font-size: 15px; color: #000; -webkit-user-select: text; user-select: text; }
	.hint { font-size: 14px; font-weight: 700; margin-top: 16px; }
	.list { flex: 1; overflow-y: auto; }
	.row { display: flex; align-items: center; gap: 12px; padding: 7px 16px; }
	.art { width: 48px; flex: none; }
	.text { flex: 1; min-width: 0; font-size: 15px; }
	.sub { font-size: 13px; color: var(--text-2); }
	.state { color: var(--text-2); }
	.state.on { color: var(--accent); }
</style>
