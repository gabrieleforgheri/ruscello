<script lang="ts">
	import { api } from '../lib/subsonic.ts'
	import { library } from '../lib/library.svelte.ts'
	import { closeSheet, openSheet } from '../lib/sheet.svelte.ts'
	import { go } from '../lib/router.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Icon from './Icon.svelte'
	import NamePrompt from './NamePrompt.svelte'

	/* Il "+" della libreria (CreateSheet.swift): una playlist nuova, o
	 * importarne una da Spotify, Apple Music o Deezer dall'area personale. */
	function playlist() {
		openSheet(NamePrompt, {
			title: t('Dai un nome alla playlist'),
			initial: t('La mia playlist n. {0}', library.playlists.filter((p) => !p.id.startsWith('dp-')).length + 1),
			confirm: t('Crea'),
			onsave: async (name: string) => {
				const r = await api<{ playlist: { id: string } }>('createPlaylist', { name })
				await library.refreshPlaylists()
				go({ name: 'playlist', id: r.playlist.id })
			}
		})
	}
</script>

<div class="list sheet-head">
	<button class="opt" onclick={playlist}>
		<span class="ic"><Icon name="playlist" size={26} weight={1.6} /></span>
		<span><b>{t('Playlist')}</b><small>{t('Crea una playlist con i tuoi brani')}</small></span>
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
