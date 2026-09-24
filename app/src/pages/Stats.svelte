<script lang="ts">
	import { go } from '../lib/router.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import TopBar from '../components/TopBar.svelte'
	import Chip from '../components/Chip.svelte'
	import Cover from '../components/Cover.svelte'
	import Failed from '../components/Failed.svelte'

	/* Statistiche d'ascolto (ListeningStatsView.swift): i numeri e le
	 * classifiche che Ruscello tiene per ogni utente (stats.ts, gli stessi
	 * del pannello), solo i propri. */
	type Entry = { id: string; name: string; sub?: string; subId?: string; cover?: string; listens: number; rank: number }
	type Report = {
		overview: { listens: number; minutes: number; tracks: number; artists: number; albums: number }
		top: { tracks: Entry[]; artists: Entry[]; albums: Entry[] }
		pulse: { step: string; data: { label?: string; key?: string; listens: number }[] }
	}
	const RANGES: [string, string][] = [['7d', t('7 giorni')], ['30d', t('30 giorni')], ['365d', t('1 anno')], ['all', t('Sempre')]]
	let range = $state('30d')
	let report = $state<Report>()
	let error = $state(false)
	let kind = $state<'artists' | 'tracks' | 'albums'>('artists')

	async function load() {
		error = false
		try {
			const r = await fetch(`/app/api/statistiche?range=${range}`, { credentials: 'same-origin' })
			if (!r.ok) throw new Error()
			report = await r.json()
		} catch {
			error = true
		}
	}
	$effect(() => {
		range
		load()
	})
	const max = $derived(Math.max(1, ...(report?.pulse.data.map((d) => d.listens) ?? [1])))
	const n = (x: number) => x.toLocaleString()
</script>

<TopBar title={t('Statistiche di ascolto')} />
<div class="page">
	<h1>{t('Statistiche di ascolto')}</h1>
	<div class="chips">
		{#each RANGES as [value, label]}<Chip selected={range === value} onclick={() => (range = value)}>{label}</Chip>{/each}
	</div>
	{#if error}
		<Failed onretry={load} />
	{:else if report}
		<div class="tiles">
			<div class="tile"><b>{n(report.overview.listens)}</b><span>{t('ascolti')}</span></div>
			<div class="tile"><b>{n(report.overview.minutes)}</b><span>{t('minuti')}</span></div>
			<div class="tile"><b>{n(report.overview.artists)}</b><span>{t('artisti')}</span></div>
			<div class="tile"><b>{n(report.overview.tracks)}</b><span>{t('brani')}</span></div>
		</div>
		{#if report.pulse.data.length > 1}
			<div class="pulse" aria-hidden="true">
				{#each report.pulse.data as d}<i style:height="{(d.listens / max) * 100}%"></i>{/each}
			</div>
		{/if}
		<div class="chips">
			<Chip selected={kind === 'artists'} onclick={() => (kind = 'artists')}>{t('Artisti')}</Chip>
			<Chip selected={kind === 'tracks'} onclick={() => (kind = 'tracks')}>{t('Brani')}</Chip>
			<Chip selected={kind === 'albums'} onclick={() => (kind = 'albums')}>{t('Album')}</Chip>
		</div>
		{#each report.top[kind] as e (e.id)}
			<button class="row" onclick={() => go(kind === 'artists' ? { name: 'artist', id: e.id } : kind === 'albums' ? { name: 'album', id: e.id } : e.subId ? { name: 'artist', id: e.subId } : { name: 'stats' })}>
				<span class="rank">{e.rank}</span>
				<div class="art" class:round={kind === 'artists'}><Cover src={e.cover} id={kind === 'artists' && !e.cover ? e.id : undefined} size={120} round={kind === 'artists'} placeholder={kind === 'artists' ? 'artist' : 'note'} /></div>
				<div class="text"><p class="ellipsis">{e.name}</p>{#if e.sub}<p class="sub ellipsis">{e.sub}</p>{/if}</div>
				<span class="count">{t('{0} ascolti', n(e.listens))}</span>
			</button>
		{:else}
			<p class="empty">{t('Nessun ascolto in questo periodo.')}</p>
		{/each}
	{:else}
		<div class="loading"><span class="spinner"></span></div>
	{/if}
</div>

<style>
	.page { padding: calc(var(--safe-top) + 56px) 0 24px; }
	h1 { font-size: 24px; font-weight: 700; padding: 0 var(--pad) 12px; }
	.chips { display: flex; gap: 8px; padding: 0 var(--pad) 16px; overflow-x: auto; scrollbar-width: none; }
	.tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding: 0 var(--pad) 16px; }
	.tile { background: var(--surface-highlight); border-radius: 8px; padding: 14px; }
	.tile b { display: block; font-size: 24px; font-weight: 800; letter-spacing: -0.02em; }
	.tile span { font-size: 13px; color: var(--text-2); }
	.pulse { display: flex; align-items: flex-end; gap: 2px; height: 80px; margin: 0 var(--pad) 20px; }
	.pulse i { flex: 1; min-height: 2px; background: var(--accent); border-radius: 2px 2px 0 0; }
	.row { width: 100%; display: flex; align-items: center; gap: 12px; padding: 7px var(--pad); text-align: left; }
	.rank { width: 20px; text-align: center; font-size: 13px; color: var(--text-2); font-variant-numeric: tabular-nums; flex: none; }
	.art { width: 48px; flex: none; }
	.text { flex: 1; min-width: 0; font-size: 15px; }
	.sub { font-size: 13px; color: var(--text-2); }
	.count { font-size: 12px; color: var(--text-2); flex: none; }
	.empty { padding: 24px var(--pad); color: var(--text-2); font-size: 14px; }
</style>
