<script lang="ts">
	/* L'iniziale del nome in un cerchio colorato, come la foto profilo di Spotify. */
	let { name, size = 32 }: { name: string; size?: number } = $props()
	const COLORS = ['#e8115b', '#1e3264', '#8c67ab', '#148a08', '#b95d06', '#0d73ec', '#e13300', '#503750']
	const color = $derived(COLORS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length])
</script>

<span class="avatar" style:width="{size}px" style:height="{size}px" style:background={color} style:font-size="{size * 0.45}px">{(name[0] ?? '').toUpperCase()}</span>

<style>
	.avatar { display: grid; place-items: center; border-radius: 50%; color: #000; font-weight: 700; flex: none; }
</style>
