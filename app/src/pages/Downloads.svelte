<script lang="ts">
	import { downloads } from '../lib/offline.svelte.ts'
	import { go } from '../lib/router.svelte.ts'
	import { t, tn } from '../lib/i18n.ts'
	import TopBar from '../components/TopBar.svelte'
	import Cover from '../components/Cover.svelte'
	import Icon from '../components/Icon.svelte'

	/* Contenuti scaricati: cosa c'e' sul telefono e cosa sta arrivando. */
</script>

<TopBar title={t('Contenuti scaricati')} />
<div class="page">
	<h1>{t('Contenuti scaricati')}</h1>
	{#each downloads.collections as c (c.id)}
		{@const p = downloads.progress[c.id]}
		<div class="row">
			<button class="open" onclick={() => go(c.kind === 'liked' ? { name: 'liked' } : { name: c.kind, id: c.id })}>
				<div class="art">
					{#if c.kind === 'liked'}<span class="liked"><Icon name="heart-fill" size={20} /></span>{:else}<Cover id={c.coverArt} size={120} />{/if}
				</div>
				<div class="text">
					<p class="ellipsis">{c.title}</p>
					<p class="sub">
						{#if p}{t('Download in corso: {0} di {1}', p.done, p.total)}{:else if downloads.state(c.id) === 'partial'}{t('Scaricati {0} di {1}: apri e tocca la freccia per riprendere', c.songIds.filter((s) => downloads.ids.has(s)).length, c.songIds.length)}{:else}{tn(c.songIds.length, '1 brano', '{0} brani')}{/if}
					</p>
					{#if p}<div class="bar"><div style:width="{(p.done / Math.max(1, p.total)) * 100}%"></div></div>{/if}
				</div>
			</button>
			<button class="x" onclick={() => downloads.remove(c.id)} aria-label={t('Rimuovi download')}><Icon name="close" size={18} /></button>
		</div>
	{:else}
		<div class="empty"><p class="title">{t('Nessun contenuto scaricato')}</p><p>{t('Tocca la freccia in una pagina album o playlist per scaricarla.')}</p></div>
	{/each}
</div>

<style>
	.page { padding: calc(var(--safe-top) + 56px) 0 24px; }
	h1 { font-size: 24px; font-weight: 700; padding: 0 var(--pad) 12px; }
	.row { display: flex; align-items: center; }
	.open { flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; padding: 8px var(--pad); text-align: left; }
	.art { width: 56px; flex: none; }
	.liked { aspect-ratio: 1; display: grid; place-items: center; border-radius: 4px; background: linear-gradient(135deg, #450af5, #c4efd9); }
	.text { flex: 1; min-width: 0; font-size: 16px; }
	.sub { font-size: 13px; color: var(--text-2); margin-top: 2px; }
	.bar { height: 3px; border-radius: 2px; background: var(--surface-highlight); margin-top: 6px; overflow: hidden; }
	.bar div { height: 100%; background: var(--accent); transition: width 0.3s; }
	.x { color: var(--text-2); padding: 12px var(--pad); }
	.empty { padding: 48px 32px; text-align: center; font-size: 14px; color: var(--text-2); }
	.empty .title { font-size: 18px; font-weight: 700; color: var(--text); margin-bottom: 6px; }
</style>
