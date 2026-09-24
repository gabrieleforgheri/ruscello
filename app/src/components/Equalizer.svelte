<script lang="ts"></script>

<!-- Le tre barrette che si muovono accanto al brano in riproduzione (PlayingIndicator). -->
<span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>

<style>
	.eq { display: inline-flex; align-items: flex-end; gap: 2px; width: 14px; height: 14px; flex: none; }
	i { width: 2.5px; border-radius: 2px; background: var(--accent); animation: bar 0.55s ease-in-out infinite alternate; }
	i:nth-child(1) { height: 4px; --to: 13px; }
	i:nth-child(2) { height: 12px; --to: 5px; animation-delay: -0.2s; }
	i:nth-child(3) { height: 7px; --to: 14px; animation-delay: -0.4s; }
	@keyframes bar { to { height: var(--to); } }
</style>
