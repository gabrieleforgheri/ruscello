<script lang="ts">
	import { getArtist, releaseGroup, type Artist } from '../lib/subsonic.ts'
	import Chip from '../components/Chip.svelte'
	import { go } from '../lib/router.svelte.ts'
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import TopBar from '../components/TopBar.svelte'
	import Cover from '../components/Cover.svelte'
	import CollectionActions from '../components/CollectionActions.svelte'

	/* "Mostra tutto" della discografia: l'elenco completo, dal piu' recente. */
	let { id }: { id: string } = $props()
	let artist = $state<Artist>()
	$effect(() => {
		getArtist(id).then((a) => (artist = a))
	})
	const all = $derived((artist?.album ?? []).toSorted((a, b) => (b.year ?? 0) - (a.year ?? 0)))
	// Spotify's discography filters; a chip appears only when it has something
	let group = $state<'all' | 'album' | 'single' | 'compilation'>('all')
	const albums = $derived(group === 'all' ? all : all.filter((a) => releaseGroup(a) === group))
	const GROUPS = [['album', t('Album')], ['single', t('Singoli e EP')], ['compilation', t('Compilation')]] as const
	const TYPE = { album: t('Album'), single: t('Singolo'), compilation: t('Compilation|tipo') }
</script>

<TopBar title={t('Discografia')} />
<div class="chips">
	{#each GROUPS.filter(([g]) => all.some((a) => releaseGroup(a) === g)) as [g, label]}
		<Chip selected={group === g} onclick={() => (group = group === g ? 'all' : g)}>{label}</Chip>
	{/each}
</div>
<div class="list">
	{#each albums as a (a.id)}
		<button class="row" onclick={() => go({ name: 'album', id: a.id })} oncontextmenu={(e) => (e.preventDefault(), openSheet(CollectionActions, { target: { kind: 'album', value: a } }))}>
			<div class="art"><Cover id={a.coverArt} size={160} /></div>
			<div class="text">
				<p class="name ellipsis">{a.name}</p>
				<p class="sub">{[a.year, TYPE[releaseGroup(a)]].filter(Boolean).join(' • ')}</p>
			</div>
		</button>
	{/each}
</div>

<style>
	.chips { display: flex; gap: 8px; padding: calc(var(--safe-top) + 60px) var(--pad) 12px; overflow-x: auto; scrollbar-width: none; }
	.chips:empty { padding-bottom: 0; }
	.row { width: 100%; display: flex; align-items: center; gap: 14px; padding: 8px var(--pad); text-align: left; }
	.art { width: 72px; flex: none; }
	.text { min-width: 0; }
	.name { font-size: 16px; font-weight: 600; }
	.sub { font-size: 13px; color: var(--text-2); margin-top: 3px; }
</style>
