<script lang="ts">
	import { nav, selectTab, type Tab } from '../lib/router.svelte.ts'
	import { t } from '../lib/i18n.ts'
	import Icon, { type IconName } from './Icon.svelte'

	/* La barra in basso (NavifyTabBar): tre schede, icona piena su quella attiva. */
	const TABS: [Tab, string, IconName, IconName][] = [
		['home', t('Home'), 'home', 'home-fill'],
		['search', t('Cerca'), 'search', 'search'],
		['library', t('La tua libreria'), 'library', 'library-fill']
	]
</script>

<nav class="tabs">
	{#each TABS as [tab, label, icon, iconOn]}
		<button class:on={nav.tab === tab} onclick={() => selectTab(tab)} aria-current={nav.tab === tab ? 'page' : undefined}>
			<Icon name={nav.tab === tab ? iconOn : icon} size={24} weight={nav.tab === tab ? 2.6 : 1.8} />
			<span>{label}</span>
		</button>
	{/each}
</nav>

<style>
	.tabs { display: flex; height: var(--tab-h); padding-top: 6px; }
	button { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 4px; color: var(--text-2); font-size: 10px; font-weight: 500; }
	button.on { color: var(--text); }
	button:active { transform: scale(0.94); }
</style>
