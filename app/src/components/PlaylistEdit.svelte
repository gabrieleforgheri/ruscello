<script lang="ts">
	import { api, type Playlist, type Song } from '../lib/subsonic.ts'
	import { library } from '../lib/library.svelte.ts'
	import { closeSheet } from '../lib/sheet.svelte.ts'
	import { toast } from '../lib/toast.svelte.ts'
	import { reorder } from '../lib/reorder.ts'
	import { shifting } from '../lib/gestures.ts'
	import { t } from '../lib/i18n.ts'
	import Cover from './Cover.svelte'
	import Icon from './Icon.svelte'

	/* Modifica di una playlist (PlaylistEditView.swift): copertina dalle foto,
	 * nome, descrizione, brani da togliere o riordinare. Si salva tutto
	 * insieme; "Annulla" non cambia niente. */
	let { playlist, onsaved }: { playlist: Playlist; onsaved: () => void } = $props()

	// una copia da modificare: la playlist vera cambia solo con "Salva"
	// svelte-ignore state_referenced_locally
	let name = $state(playlist.name)
	// svelte-ignore state_referenced_locally
	let comment = $state(playlist.comment ?? '')
	// svelte-ignore state_referenced_locally
	let songs = $state<(Song & { k: number })[]>((playlist.entry ?? []).map((s, k) => ({ ...s, k })))
	let cover = $state<Blob>()
	let preview = $state<string>()
	let busy = $state(false)
	const changedSongs = $derived(songs.map((s) => s.k).join() !== (playlist.entry ?? []).map((_, k) => k).join())

	/** La foto scelta, ritagliata al centro e ridotta a 600x600 sul telefono:
	 *  al server arriva un JPEG di un centinaio di KB, non la foto intera. */
	async function pick(e: Event) {
		const file = (e.currentTarget as HTMLInputElement).files?.[0]
		if (!file) return
		const bitmap = await createImageBitmap(file)
		const side = Math.min(bitmap.width, bitmap.height)
		const canvas = document.createElement('canvas')
		canvas.width = canvas.height = 600
		canvas.getContext('2d')!.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 600, 600)
		cover = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/jpeg', 0.85))
		if (preview) URL.revokeObjectURL(preview)
		preview = URL.createObjectURL(cover)
	}

	async function save() {
		if (busy || !name.trim()) return
		busy = true
		try {
			// l'ordine nuovo: Subsonic non sa spostare, si riscrive l'elenco intero
			if (changedSongs) await api('createPlaylist', { playlistId: playlist.id, songId: songs.map((s) => s.id) })
			if (name.trim() !== playlist.name || comment !== (playlist.comment ?? ''))
				await api('updatePlaylist', { playlistId: playlist.id, name: name.trim(), comment })
			if (cover) {
				const res = await fetch(`/app/api/playlist/${encodeURIComponent(playlist.id)}/copertina`, { method: 'POST', body: cover, headers: { 'content-type': 'image/jpeg' } })
				if (!res.ok) throw new Error('copertina')
			}
			await library.refreshPlaylists()
			onsaved()
			closeSheet()
		} catch {
			toast(t('Non è stato possibile salvare'))
		} finally {
			busy = false
		}
	}
</script>

<div class="edit">
	<div class="bar sheet-head">
		<button onclick={closeSheet}>{t('Annulla')}</button>
		<h3>{t('Modifica playlist')}</h3>
		<button class="save" disabled={busy || !name.trim()} onclick={save}>{t('Salva')}</button>
	</div>
	<div class="scroll">
		<label class="cover">
			<div class="art"><Cover id={preview ? undefined : playlist.coverArt} src={preview} size={400} placeholder="playlist" /></div>
			<span>{t('Cambia copertina')}</span>
			<input type="file" accept="image/*" onchange={pick} hidden />
		</label>
		<input class="name" bind:value={name} maxlength="100" aria-label={t('Nome')} />
		<input class="comment" bind:value={comment} maxlength="300" placeholder={t('Aggiungi una descrizione')} aria-label={t('Descrizione')} />
		<ul use:reorder={{ onmove: (from, to) => { const [m] = songs.splice(from, 1); songs.splice(to, 0, m!) } }}>
			{#each songs as song, i (song.k)}
				<li data-row>
					<button class="remove" onclick={() => shifting() && songs.splice(i, 1)} aria-label={t('Rimuovi {0}', song.title)}><Icon name="minus" size={14} weight={3} /></button>
					<div class="text">
						<p class="ellipsis">{song.title}</p>
						<p class="sub ellipsis">{song.artist}</p>
					</div>
					<span class="handle" aria-label={t('Trascina per riordinare')}><Icon name="drag" size={20} /></span>
				</li>
			{/each}
		</ul>
	</div>
</div>

<style>
	.edit { display: flex; flex-direction: column; height: 82vh; }
	.bar { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; padding: 4px 16px 12px; font-size: 15px; }
	.bar button:first-child { justify-self: start; }
	h3 { font-size: 16px; font-weight: 700; }
	.save { justify-self: end; font-weight: 700; color: var(--accent); }
	.save:disabled { opacity: 0.4; }
	.scroll { flex: 1; overflow-y: auto; padding-bottom: 24px; }
	.cover { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 8px 0 16px; font-size: 13px; font-weight: 700; cursor: pointer; }
	.art { width: 140px; }
	.name, .comment { display: block; width: calc(100% - 2 * var(--pad)); margin: 0 var(--pad) 12px; background: none; border: 0; border-bottom: 1px solid var(--divider); color: var(--text); font: inherit; text-align: center; outline: none; padding: 8px 0; -webkit-user-select: text; user-select: text; }
	.name { font-size: 22px; font-weight: 700; }
	.comment { font-size: 14px; color: var(--text-2); }
	ul { list-style: none; margin: 8px 0 0; padding: 0; }
	li { display: flex; align-items: center; gap: 14px; padding: 8px var(--pad); background: var(--sheet); position: relative; }
	li:global(.lifted) { z-index: 2; background: var(--surface-highlight); box-shadow: 0 6px 20px rgb(0 0 0 / 0.5); }
	.remove { width: 22px; height: 22px; border-radius: 50%; border: 1.5px solid var(--text-2); color: var(--text); display: grid; place-items: center; flex: none; }
	.text { flex: 1; min-width: 0; font-size: 15px; }
	.sub { font-size: 13px; color: var(--text-2); }
	.handle { color: var(--text-2); padding: 8px; margin: -8px; touch-action: none; cursor: grab; }
</style>
