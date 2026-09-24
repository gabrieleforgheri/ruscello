<script lang="ts">
	import { coverUrl } from '../lib/subsonic.ts'
	let { id, size = 300, radius = 'var(--art-r)', alt = '' }: { id?: string; size?: number; radius?: string; alt?: string } = $props()
	let failed = $state(false)
</script>

<!-- le copertine arrivano da /rest col cookie della sessione -->
<div class="cover" style:border-radius={radius}>
	{#if id && !failed}
		<img src={coverUrl(id, size)} {alt} loading="lazy" decoding="async" onerror={() => (failed = true)} />
	{/if}
</div>

<style>
	.cover { aspect-ratio: 1; width: 100%; background: var(--placeholder); overflow: hidden; }
	img { width: 100%; height: 100%; object-fit: cover; }
</style>
