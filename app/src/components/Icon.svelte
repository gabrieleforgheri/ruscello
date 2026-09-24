<script lang="ts" module>
	/* Le icone, disegnate a mano sul modello degli SF Symbols che usa Navify
	 * (quelle di Spotify sono proprietarie). 24x24; "f:" = piena, il resto a
	 * tratto, che segue lo spessore di `weight`. */
	const ICONS = {
		play: 'f:M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z',
		pause: 'f:M6 4h4v16H6zM14 4h4v16h-4z',
		next: 'f:M5 5.2v13.6a.8.8 0 0 0 1.24.66L16 13v5.5a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5v-13a.5.5 0 0 0-.5-.5h-2a.5.5 0 0 0-.5.5V11L6.24 4.54A.8.8 0 0 0 5 5.2Z',
		previous: 'f:M19 5.2v13.6a.8.8 0 0 1-1.24.66L8 13v5.5a.5.5 0 0 1-.5.5h-2a.5.5 0 0 1-.5-.5v-13a.5.5 0 0 1 .5-.5h2a.5.5 0 0 1 .5.5V11l9.76-6.46A.8.8 0 0 1 19 5.2Z',
		back: 'M15 4l-8 8 8 8',
		down: 'M4 8l8 8 8-8',
		right: 'M9 5l7 7-7 7',
		close: 'M5 5l14 14M19 5L5 19',
		check: 'M4 12.5l5 5L20 6.5',
		plus: 'M12 4v16M4 12h16',
		minus: 'M5 12h14',
		more: 'f:M5 10.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6Zm7 0a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6Zm7 0a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6Z',
		home: 'M3.5 10.5 12 3.5l8.5 7V20a.5.5 0 0 1-.5.5h-5v-6h-6v6H4a.5.5 0 0 1-.5-.5Z',
		'home-fill': 'f:M12 2.7 2.5 10.5V20A1.5 1.5 0 0 0 4 21.5h6v-6.5h4v6.5h6a1.5 1.5 0 0 0 1.5-1.5v-9.5Z',
		search: 'M10.5 3.5a7 7 0 1 1 0 14 7 7 0 0 1 0-14ZM15.5 15.5l5 5',
		library: 'M4 3.5v17M9 3.5v17M13.5 4.5l6 15.5',
		'library-fill': 'f:M2.5 3h3v18h-3zM7.5 3h3v18h-3zM12.3 4.4l2.8-1.1 6.6 16.9-2.8 1.1z',
		heart: 'M12 20.5s-8.5-5.1-8.5-11A4.8 4.8 0 0 1 12 6.6a4.8 4.8 0 0 1 8.5 2.9c0 5.9-8.5 11-8.5 11Z',
		'heart-fill': 'f:M12 21.3s-9.3-5.5-9.3-11.8A5.6 5.6 0 0 1 12 5.5a5.6 5.6 0 0 1 9.3 4c0 6.3-9.3 11.8-9.3 11.8Z',
		'add-circle': 'M12 2.8a9.2 9.2 0 1 1 0 18.4 9.2 9.2 0 0 1 0-18.4ZM12 8v8M8 12h8',
		'saved-circle': 'f:M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm4.9 6.3-6.3 6.3-3.2-3.2-1.4 1.4 4.6 4.6 7.7-7.7Z',
		shuffle: 'M3 7h3.5c3.8 0 5.2 10 9 10H21M18 14l3 3-3 3M3 17h3.5c1.4 0 2.4-1.3 3.3-3M13.2 10c.9-1.7 1.9-3 3.3-3H21M18 4l3 3-3 3',
		repeat: 'M4 11V9a3 3 0 0 1 3-3h13M17 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H4M7 21l-3-3 3-3',
		queue: 'M4 6h12M4 11h12M4 16h7M15.5 14v6.5l5-3.2Z',
		lyrics: 'M4 5h16M4 10h16M4 15h10M4 20h7',
		download: 'M12 2.8a9.2 9.2 0 1 1 0 18.4 9.2 9.2 0 0 1 0-18.4ZM12 7v9M8 12.5l4 4 4-4',
		downloaded: 'f:M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm-1 5v7.6L7.7 11.3l-1.4 1.4 5.7 5.7 5.7-5.7-1.4-1.4-3.3 3.3V7Z',
		clock: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18ZM12 7v5l3.2 2',
		timer: 'M12 5.5a7.5 7.5 0 1 1 0 15 7.5 7.5 0 0 1 0-15ZM12 9v4l2.5 2M10 2.5h4',
		airplay: 'M6 17H4.5A1.5 1.5 0 0 1 3 15.5v-10A1.5 1.5 0 0 1 4.5 4h15A1.5 1.5 0 0 1 21 5.5v10a1.5 1.5 0 0 1-1.5 1.5H18M12 14l5.5 6.5h-11Z',
		share: 'M12 3v12M7.5 7.5 12 3l4.5 4.5M5 11.5v8a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5v-8',
		album: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18ZM12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5Z',
		artist: 'M12 3.5a4 4 0 1 1 0 8 4 4 0 0 1 0-8ZM4.5 20.5c.8-3.6 3.8-6 7.5-6s6.7 2.4 7.5 6',
		playlist: 'M4 6h11M4 11h11M4 16h6M17 17.5V5l4 1.5M17 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
		note: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm11-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
		pencil: 'M15.5 4.5l4 4L8 20H4v-4ZM13 7l4 4',
		trash: 'M4 6.5h16M9 6.5V4h6v2.5M6.5 6.5 7.5 20h9l1-13.5M10 10.5v6M14 10.5v6',
		grid: 'M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z',
		list: 'M8.5 6H20M8.5 12H20M8.5 18H20M4 6h.5M4 12h.5M4 18h.5',
		sort: 'M7 4v16M3.5 16.5 7 20l3.5-3.5M17 20V4M13.5 7.5 17 4l3.5 3.5',
		drag: 'M4 8h16M4 12h16M4 16h16',
		settings: 'M12 8.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7ZM19.4 13.5a7.7 7.7 0 0 0 0-3l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2.6-1.5L14 2.5h-4l-.4 2.5A7.6 7.6 0 0 0 7 6.5l-2.4-1-2 3.4 2 1.6a7.7 7.7 0 0 0 0 3l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2.6 1.5l.4 2.5h4l.4-2.5a7.6 7.6 0 0 0 2.6-1.5l2.4 1 2-3.4Z',
		stats: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
		external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
		logout: 'M15 4h3.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H15M10 16l-4-4 4-4M6 12h10',
		offline: 'M2 8.5a15 15 0 0 1 20 0M5.5 12a10 10 0 0 1 13 0M9 15.5a5 5 0 0 1 6 0M12 19.5h.01M3 3l18 18',
		pin: 'f:M14.5 2.5 21.5 9.5l-2.2.9-3.3 3.3.6 4.6-1.8 1.8-4-4-5.3 5.3-1-1 5.3-5.3-4-4 1.8-1.8 4.6.6 3.3-3.3Z',
		volume: 'f:M3 9.5h4l5-4.5v14l-5-4.5H3ZM15.5 8.5a5 5 0 0 1 0 7l-1.1-1.1a3.4 3.4 0 0 0 0-4.8ZM18 6a8.5 8.5 0 0 1 0 12l-1.1-1.1a7 7 0 0 0 0-9.8Z',
		mute: 'f:M3 9.5h4l5-4.5v14l-5-4.5H3Zm12.3.1 1.1-1.1 2.1 2.1 2.1-2.1 1.1 1.1-2.1 2.1 2.1 2.1-1.1 1.1-2.1-2.1-2.1 2.1-1.1-1.1 2.1-2.1Z',
		collapse: 'M4 10h6V4M10 10 3 3M20 14h-6v6M14 14l7 7',
		'panel-close': 'M3.5 4.5h17v15h-17zM9 4.5v15M13 9.5l2.5 2.5-2.5 2.5',
		expand: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
		fullscreen: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
		miniplayer: 'M3.5 5h17v14h-17zM12.5 12h5v4h-5z',
		radio: 'M12 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3ZM8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.5 5.5a9.2 9.2 0 0 0 0 13M18.5 5.5a9.2 9.2 0 0 1 0 13',
		browse: 'M4 9.5h16v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5ZM6.5 6h11M9 3h6M9.5 14h5',
		devices: 'M3.5 5h11v8h-11zM2 16h14M18.5 8h2.5a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-2.5a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z',
		laptop: 'M4.5 5.5h15v10h-15zM2 18.5h20',
		phone: 'M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3ZM11 18h2',
		tablet: 'M5.5 3h13A1.5 1.5 0 0 1 20 4.5v15a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19.5v-15A1.5 1.5 0 0 1 5.5 3ZM11 18h2',
		mic: 'M12 2.5a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0v-6a3 3 0 0 1 3-3ZM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21',
		'volume-low': 'f:M3 9.5h4l5-4.5v14l-5-4.5H3ZM15.5 8.5a5 5 0 0 1 0 7l-1.1-1.1a3.4 3.4 0 0 0 0-4.8Z',
		key: 'M8 11.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9ZM11.2 12.8 20 4M16.5 7.5l2.5 2.5M14 10l2 2'
	} as const
	export type IconName = keyof typeof ICONS
</script>

<script lang="ts">
	let { name, size = 24, weight = 2 }: { name: IconName; size?: number; weight?: number } = $props()
	const d = $derived(ICONS[name] as string)
	const filled = $derived(d.startsWith('f:'))
</script>

<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill={filled ? 'currentColor' : 'none'} stroke={filled ? 'none' : 'currentColor'} stroke-width={weight} stroke-linecap="round" stroke-linejoin="round">
	<path d={filled ? d.slice(2) : d} />
</svg>

<style>
	svg { display: block; flex: none; }
</style>
