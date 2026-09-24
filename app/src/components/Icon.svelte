<script lang="ts">
	/* Le icone, disegnate a mano sul modello degli SF Symbols che usa Navify
	 * (il set di Spotify e' proprietario). Riempite, 24x24. */
	const PATHS = {
		play: 'M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z',
		pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
		next: 'M5 5.2v13.6a.8.8 0 0 0 1.24.66L16 13v5.5a.5.5 0 0 0 .5.5h2a.5.5 0 0 0 .5-.5v-13a.5.5 0 0 0-.5-.5h-2a.5.5 0 0 0-.5.5V11L6.24 4.54A.8.8 0 0 0 5 5.2Z',
		previous: 'M19 5.2v13.6a.8.8 0 0 1-1.24.66L8 13v5.5a.5.5 0 0 1-.5.5h-2a.5.5 0 0 1-.5-.5v-13a.5.5 0 0 1 .5-.5h2a.5.5 0 0 1 .5.5V11l9.76-6.46A.8.8 0 0 1 19 5.2Z',
		back: 'M15.7 3.3a1 1 0 0 1 0 1.4L8.4 12l7.3 7.3a1 1 0 0 1-1.4 1.4l-8-8a1 1 0 0 1 0-1.4l8-8a1 1 0 0 1 1.4 0Z',
		airplay: 'M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-2.2l-1.6-2H20V6H4v10h3.8l-1.6 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm8 9 6 8H6l6-8Z'
	} as const

	let { name, size = 24 }: { name: keyof typeof PATHS; size?: number } = $props()
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={PATHS[name]} /></svg>
