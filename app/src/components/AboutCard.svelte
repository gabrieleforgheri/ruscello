<script lang="ts" module>
	// the sheet is this same component with `full`
	import AboutSheet from './AboutCard.svelte'
	export type About = { listeners?: number; avatar?: string; gallery?: string[]; bio?: string }
</script>

<script lang="ts">
	import { openSheet } from '../lib/sheet.svelte.ts'
	import { lang, t } from '../lib/i18n.ts'

	/* "About" on an artist page, as in Spotify: the first gallery photo with
	 * monthly listeners and the start of the biography (src/spotify.ts). A tap
	 * opens the sheet (`full`) with the whole gallery, swiped sideways, and the
	 * whole biography. Hidden when Spotify has neither photos nor biography. */
	let { name, about, full = false }: { name: string; about: About; full?: boolean } = $props()

	const photos = $derived(about.gallery?.length ? about.gallery : about.avatar ? [about.avatar] : [])
	const listeners = $derived(about.listeners ? t('{0} ascoltatori mensili', new Intl.NumberFormat(lang).format(about.listeners)) : '')
</script>

{#if full}
	<div class="sheet">
		<h3 class="sheet-head">{name}</h3>
		{#if photos.length}
			<div class="gallery">
				{#each photos as src (src)}<img {src} alt="" loading="lazy" />{/each}
			</div>
		{/if}
		<div class="text">
			{#if listeners}<p class="listeners">{listeners}</p>{/if}
			{#if about.bio}<p class="bio">{about.bio}</p>{/if}
		</div>
	</div>
{:else if photos.length || about.bio}
	<button class="card" onclick={() => openSheet(AboutSheet, { name, about, full: true })}>
		<h2>{t('Informazioni')}</h2>
		{#if photos[0]}<div class="photo" style:background-image={`url("${photos[0]}")`}></div>{/if}
		<div class="pad" class:alone={!photos[0]}>
			{#if listeners}<p class="listeners">{listeners}</p>{/if}
			{#if about.bio}<p class="bio clamp">{about.bio}</p>{/if}
		</div>
	</button>
{/if}

<style>
	.card { display: block; width: calc(100% - 2 * var(--pad)); margin: 0 var(--pad); text-align: left; }
	h2 { font-size: 18px; font-weight: 700; margin-bottom: 10px; }
	.photo { aspect-ratio: 4 / 3; max-height: 420px; width: 100%; border-radius: 8px 8px 0 0; background: #333 center 25% / cover; }
	.pad { padding: 16px; border-radius: 0 0 8px 8px; background: var(--surface-highlight); }
	.pad.alone { border-radius: 8px; }
	.listeners { font-size: 16px; font-weight: 700; }
	.bio { font-size: 14px; line-height: 1.5; color: var(--text-2); margin-top: 8px; white-space: pre-line; }
	.clamp { display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }

	.sheet { display: flex; flex-direction: column; min-height: 0; overflow-y: auto; padding-bottom: 20px; }
	h3 { font-size: 20px; font-weight: 700; padding: 4px 20px 12px; }
	.gallery { display: flex; gap: 8px; overflow-x: auto; scroll-snap-type: x mandatory; padding: 0 20px; scroll-padding: 0 20px; scrollbar-width: none; flex: none; }
	.gallery img { flex: none; width: min(80%, 420px); aspect-ratio: 1; object-fit: cover; border-radius: 8px; scroll-snap-align: start; background: #333; }
	.text { padding: 16px 20px 0; }
</style>
