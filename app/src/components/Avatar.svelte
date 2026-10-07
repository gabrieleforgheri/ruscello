<script lang="ts">
	import { isPrivate } from '../lib/private.svelte.ts'
	import Icon from './Icon.svelte'
	/* L'iniziale del nome in un cerchio colorato, come la foto profilo di Spotify; in una
	 * sessione privata il lucchetto sopra, come Spotify. */
	let { name, size = 32 }: { name: string; size?: number } = $props()
	const COLORS = ['#e8115b', '#1e3264', '#8c67ab', '#148a08', '#b95d06', '#0d73ec', '#e13300', '#503750']
	const color = $derived(COLORS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length])
	const locked = $derived(isPrivate())
</script>

<span class="avatar" style:width="{size}px" style:height="{size}px" style:background={color} style:font-size="{size * 0.45}px">{(name[0] ?? '').toUpperCase()}{#if locked}<span class="lock" style:width="{Math.max(14, size * 0.42)}px" style:height="{Math.max(14, size * 0.42)}px"><Icon name="lock" size={Math.max(9, size * 0.26)} weight={2.4} /></span>{/if}</span>

<style>
	.avatar { position: relative; display: grid; place-items: center; border-radius: 50%; color: #000; font-weight: 700; flex: none; }
	.lock { position: absolute; right: -3px; bottom: -3px; display: grid; place-items: center; border-radius: 50%; background: #1e5bff; color: #fff; box-shadow: 0 0 0 2px var(--base); }
</style>
