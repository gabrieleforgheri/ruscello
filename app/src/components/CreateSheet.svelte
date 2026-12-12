<script lang="ts">
	import { api } from '../lib/subsonic.ts'
	import { library, isOwn } from '../lib/library.svelte.ts'
	import { closeSheet, openSheet } from '../lib/sheet.svelte.ts'
	import { go } from '../lib/router.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Icon from './Icon.svelte'
	import NamePrompt from './NamePrompt.svelte'
	import { blendInvite } from '../lib/mixes.ts'
	import { toast } from '../lib/toast.svelte.ts'
	import { layout } from '../lib/layout.svelte.ts'

	/* Il "+" della libreria (CreateSheet.swift): una playlist nuova, o
	 * importarne una da Spotify, Apple Music o Deezer dall'area personale. */
	function playlist() {
		openSheet(NamePrompt, {
			title: t('Dai un nome alla playlist'),
			initial: t('La mia playlist n. {0}', library.playlists.filter(isOwn).length + 1),
			confirm: t('Crea'),
			onsave: async (name: string) => {
				const r = await api<{ playlist: { id: string } }>('createPlaylist', { name })
				await library.refreshPlaylists()
				go({ name: 'playlist', id: r.playlist.id })
			}
		})
	}

	/** Blend, like Spotify: a link to send; the Blend exists once the other one accepts. */
	async function blend() {
		closeSheet()
		const url = await blendInvite().catch(() => undefined)
		if (!url) return toast(t('Hai già troppe Blend'))
		const text = t('Unisci i tuoi gusti ai miei in una Blend su yG Music')
		if (!layout.desktop && 'share' in navigator) return navigator.share({ title: 'Blend', text, url }).catch(() => {})
		await navigator.clipboard.writeText(url).then(
			() => toast(t('Link dell\'invito copiato: mandalo a chi vuoi')),
			() => toast(t('Non è stato possibile copiare il link'))
		)
	}
</script>

<div class="list sheet-head">
	<button class="opt" onclick={playlist}>
		<span class="ic"><Icon name="playlist" size={26} weight={1.6} /></span>
		<span><b>{t('Playlist')}</b><small>{t('Crea una playlist con i tuoi brani')}</small></span>
	</button>
	<button class="opt" onclick={blend}>
		<span class="ic"><Icon name="shuffle-smart" size={24} weight={1.6} /></span>
		<span><b>Blend</b><small>{t('Unisci i tuoi gusti con quelli di un amico')}</small></span>
	</button>
	<a class="opt" href="https://yrb4g.com/account/musica#importa" onclick={closeSheet}>
		<span class="ic"><Icon name="external" size={24} weight={1.6} /></span>
		<span><b>{t('Importa una playlist')}</b><small>{t('Da Spotify, Apple Music, Deezer o un file CSV')}</small></span>
	</a>
</div>

<style>
	.list { padding: 8px 0 16px; }
	.opt { width: 100%; display: flex; align-items: center; gap: 16px; padding: 12px 20px; text-align: left; color: inherit; text-decoration: none; }
	.ic { width: 52px; height: 52px; border-radius: 50%; background: var(--surface-highlight); display: grid; place-items: center; flex: none; }
	b { display: block; font-size: 16px; }
	small { display: block; font-size: 13px; color: var(--text-2); margin-top: 2px; }
</style>
