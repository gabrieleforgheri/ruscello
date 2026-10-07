<script lang="ts">
	import { t } from '../lib/i18n.ts'
	import Icon from './Icon.svelte'
	/* "Cerca in questa pagina" e "Ordina", in cima a playlist e preferiti (FindInListView.swift). */
	let { value = $bindable(''), sortLabel, onsort }: { value?: string; sortLabel?: string; onsort?: () => void } = $props()
</script>

<div class="find">
	<label class="field">
		<Icon name="search" size={16} />
		<input data-find bind:value placeholder={t('Cerca in questa pagina')} type="search" enterkeyhint="search" />
	</label>
	{#if onsort}<button class="sort" onclick={onsort}>{sortLabel ?? t('Ordina')}</button>{/if}
</div>

<style>
	.find { position: relative; display: flex; gap: 8px; padding: 0 var(--pad) 16px; }
	.field { flex: 1; display: flex; align-items: center; gap: 8px; height: 34px; padding: 0 10px; border-radius: 5px; background: rgb(255 255 255 / 0.1); color: var(--text-2); }
	input { flex: 1; min-width: 0; background: none; border: 0; outline: none; color: var(--text); font: inherit; font-size: 13px; -webkit-user-select: text; user-select: text; }
	input::placeholder { color: var(--text-2); }
	.sort { flex: none; max-width: 45%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; height: 34px; padding: 0 12px; border-radius: 5px; background: rgb(255 255 255 / 0.1); font-size: 13px; font-weight: 600; }
</style>
