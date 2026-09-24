<script lang="ts">
	import { api, type Song } from '../lib/subsonic.ts'
	import { library } from '../lib/library.svelte.ts'
	import { closeSheet, openSheet } from '../lib/sheet.svelte.ts'
	import { toast } from '../lib/toast.svelte.ts'
	import { t, tn } from '../lib/i18n.ts'
	import Cover from './Cover.svelte'
	import Icon from './Icon.svelte'
	import NamePrompt from './NamePrompt.svelte'

	/* "Aggiungi a una playlist": le proprie playlist, o una nuova. */
	let { songs }: { songs: Song[] } = $props()
	let added = $state(new Set<string>())
	const mine = $derived(library.playlists.filter((p) => !p.id.startsWith('dp-')))

	async function add(id: string, name: string) {
		await api('updatePlaylist', { playlistId: id, songIdToAdd: songs.map((s) => s.id) })
		added = new Set([...added, id])
		toast(t('Aggiunto a {0}', name))
		library.refreshPlaylists()
	}

	function create() {
		openSheet(NamePrompt, {
			title: t('Dai un nome alla playlist'),
			initial: t('La mia playlist n. {0}', mine.length + 1),
			confirm: t('Crea'),
			onsave: async (name: string) => {
				await api('createPlaylist', { name, songId: songs.map((s) => s.id) })
				toast(t('Aggiunto a {0}', name))
				await library.refreshPlaylists()
				closeSheet()
				setTimeout(closeSheet, 300)
			}
		})
	}
</script>

<div class="sheet-head"><h3>{t('Aggiungi a una playlist')}</h3></div>
<div class="list">
	<button class="new press-soft" onclick={create}>{t('Nuova playlist')}</button>
	{#each mine as p (p.id)}
		<button class="row" onclick={() => !added.has(p.id) && add(p.id, p.name)}>
			<div class="art"><Cover id={p.coverArt} size={120} placeholder="playlist" /></div>
			<div class="text">
				<p class="ellipsis">{p.name}</p>
				<p class="sub">{tn(p.songCount ?? 0, '1 brano', '{0} brani')}</p>
			</div>
			<span class="state" class:on={added.has(p.id)}><Icon name={added.has(p.id) ? 'saved-circle' : 'add-circle'} size={24} weight={1.6} /></span>
		</button>
	{/each}
</div>

<style>
	.sheet-head { padding: 6px 20px 12px; text-align: center; }
	h3 { font-size: 16px; font-weight: 700; }
	.list { overflow-y: auto; padding: 4px 0 16px; }
	.new { display: block; margin: 4px auto 16px; background: #fff; color: #000; font-weight: 700; font-size: 14px; padding: 12px 22px; border-radius: 999px; }
	.row { width: 100%; display: flex; align-items: center; gap: 12px; padding: 7px 20px; text-align: left; }
	.art { width: 48px; flex: none; }
	.text { flex: 1; min-width: 0; font-size: 15px; }
	.sub { font-size: 13px; color: var(--text-2); }
	.state { color: var(--text-2); }
	.state.on { color: var(--accent); }
</style>
