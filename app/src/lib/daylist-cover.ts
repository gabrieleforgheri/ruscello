/* No imports: coverUrl (subsonic.ts) draws it, and subsonic.ts is under everything. */

/** The daylist's cover: a gradient with the colours of the time of day and its name, like Spotify's. */
const PART_COLORS: Record<string, [string, string]> = {
	earlyMorning: ['#ffb199', '#ff0844'],
	morning: ['#f9d423', '#ff4e50'],
	afternoon: ['#00c9ff', '#92fe9d'],
	evening: ['#fc5c7d', '#6a82fb'],
	night: ['#3a1c71', '#d76d77'],
	lateNight: ['#0f2027', '#2c5364']
}
export function daylistCover(part: string) {
	const [a, b] = (Object.hasOwn(PART_COLORS, part) && PART_COLORS[part]) || PART_COLORS.afternoon!
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><radialGradient id="r" cx=".8" cy=".2" r=".7"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><rect width="300" height="300" fill="url(#g)"/><rect width="300" height="300" fill="url(#r)"/><text x="22" y="272" font-family="system-ui,-apple-system,Helvetica,Arial,sans-serif" font-size="56" font-weight="800" letter-spacing="-2" fill="#fff">daylist</text></svg>`
	return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
