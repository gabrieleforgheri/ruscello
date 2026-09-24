<script lang="ts">
	import { player } from '../lib/player.svelte.ts'
	import { closeSheet } from '../lib/sheet.svelte.ts'
	import { toast } from '../lib/toast.svelte.ts'
	import { t, tn } from '../lib/i18n.ts'
	import Icon from './Icon.svelte'

	/* Timer di spegnimento: la musica si ferma dopo un tempo o a fine brano. */
	const OPTIONS: [string, { minutes: number } | { endOfTrack: true }][] = [
		...[5, 10, 15, 30, 45].map((m): [string, { minutes: number }] => [t('{0} minuti', m), { minutes: m }]),
		[tn(1, '1 ora', '{0} ore'), { minutes: 60 }],
		[t('Fine del brano'), { endOfTrack: true }]
	]
	const is = (o: { minutes: number } | { endOfTrack: true }) =>
		!!player.sleep && ('endOfTrack' in o ? 'endOfTrack' in player.sleep : 'minutes' in player.sleep && player.sleep.minutes === o.minutes)
</script>

<div class="sheet-head"><h3>{t('Timer di spegnimento')}</h3></div>
<div class="list">
	{#each OPTIONS as [label, option]}
		<button class="opt" class:on={is(option)} onclick={() => (player.setSleep(option), toast(t('Il timer di spegnimento è impostato')), closeSheet())}>
			{label}{#if is(option)}<Icon name="check" size={18} />{/if}
		</button>
	{/each}
	{#if player.sleep}
		<button class="opt off" onclick={() => (player.setSleep(undefined), toast(t('Timer di spegnimento disattivato')), closeSheet())}>{t('Disattiva il timer')}</button>
	{/if}
</div>

<style>
	.sheet-head { padding: 6px 20px 8px; }
	h3 { font-size: 13px; font-weight: 700; }
	.list { overflow-y: auto; padding-bottom: 12px; }
	.opt { width: 100%; display: flex; justify-content: space-between; align-items: center; padding: 13px 20px; font-size: 17px; text-align: left; }
	.opt.on { color: var(--accent); }
	.off { color: var(--text-2); }
</style>
