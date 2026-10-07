<script lang="ts">
	import { SHORTCUTS } from '../lib/shortcuts.ts'
	import { t } from '../lib/i18n.ts'
	/* ⌘/ : the keyboard shortcuts, like Spotify desktop's "Keyboard shortcuts" dialog. */
</script>

<div class="sheet-head"><h3>{t('Scorciatoie da tastiera')}</h3></div>
<div class="list">
	{#each SHORTCUTS as group}
		<h4>{group.title}</h4>
		{#each group.rows as s}
			<div class="row"><span>{s.label}</span><span class="keys">{#each s.keys as k}<kbd>{k}</kbd>{/each}</span></div>
		{/each}
	{/each}
</div>

<style>
	.sheet-head { padding: 6px 24px 12px; }
	h3 { font-size: 20px; font-weight: 700; }
	.list { overflow-y: auto; padding: 0 24px 20px; }
	h4 { margin: 16px 0 8px; font-size: 14px; font-weight: 700; color: var(--text-2); }
	.row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 6px 0; font-size: 14px; }
	.keys { display: flex; gap: 4px; flex: none; }
	kbd { min-width: 24px; padding: 2px 8px; border-radius: 4px; background: #3e3e3e; font: inherit; font-size: 13px; font-weight: 700; text-align: center; }
</style>
