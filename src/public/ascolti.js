/* Statistiche degli ascolti: la vista "Statistiche" dell'admin e le schede
 * "in ascolto ora" che usa anche la home. Tutto lo stato sta nell'hash,
 * #/statistiche[/u|artist|album/<id>]?r=<periodo>, cosi' ogni vista ha un
 * indirizzo. */

export const esc = (s) => String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c])
const nf = new Intl.NumberFormat('it-IT')
export const num = (n) => nf.format(n ?? 0)
const TZ = 'Europe/Rome'
const dt = new Intl.DateTimeFormat('it-IT', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const dshort = new Intl.DateTimeFormat('it-IT', { timeZone: 'UTC', day: 'numeric', month: 'short' })
const dlong = new Intl.DateTimeFormat('it-IT', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' })
const mlong = new Intl.DateTimeFormat('it-IT', { timeZone: 'UTC', month: 'long', year: 'numeric' })
const day = (s) => new Date(s.length === 7 ? `${s}-01T00:00:00Z` : `${s}T00:00:00Z`)
export const hours = (min) => min >= 120 ? `${num(Math.round(min / 60))} h` : `${num(min)} min`
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
export function ago(ms) {
	const s = (Date.now() - ms) / 1000
	if (s < 60) return 'adesso'
	if (s < 3600) return `${Math.floor(s / 60)} min fa`
	if (s < 86400) return `${Math.floor(s / 3600)} h fa`
	if (s < 7 * 86400) return `${Math.floor(s / 86400)} g fa`
	return dt.format(ms)
}
const thumb = (url, size = 80) => url ? url.replace(/\/\d+x\d+-/, `/${size}x${size}-`) : ''
const cover = (url, round) => url
	? `<img class="cover${round ? ' round' : ''}" loading="lazy" src="${esc(thumb(url))}" alt="">`
	: `<span class="cover${round ? ' round' : ''}"></span>`
const QUALITY = { flac: 'FLAC', mp3_320: 'MP3 320', mp3_128: 'MP3 128' }
const SOURCE = { scrobble: 'scrobble', stream: 'stream', maloja: 'Maloja', plays: 'senza data' }
const RANGE_LABEL = { today: 'oggi', '7d': 'ultimi 7 giorni', '30d': 'ultimi 30 giorni', '365d': 'ultimi 12 mesi', all: 'da sempre' }
/** "2026-09-01..2026-09-22" -> ["2026-09-01", "2026-09-22"] */
const customRange = (range) => /^\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}$/.test(range) ? range.split('..') : undefined
const rangeLabel = (range) => {
	const c = customRange(range)
	if (!c) return RANGE_LABEL[range] ?? range
	return c[0] === c[1] ? dlong.format(day(c[0])) : `dal ${dlong.format(day(c[0]))} al ${dlong.format(day(c[1]))}`
}

export async function statsApi(path) {
	const res = await fetch('api/stats' + path)
	const data = await res.json().catch(() => ({}))
	if (!res.ok) throw new Error(data.error ?? res.statusText)
	return data
}

/* ---------- indirizzi ---------- */

/** #/statistiche/u/3?r=30d -> { kind: 'u', id: '3', range: '30d' } */
export function statsRoute() {
	const [path, query] = location.hash.slice(1).split('?')
	const parts = path.split('/').filter(Boolean).slice(1)
	const range = new URLSearchParams(query).get('r') || (parts[0] === 'artist' || parts[0] === 'album' ? 'all' : '30d')
	return { kind: parts[0] || 'server', id: parts[1], range }
}
const href = (kind, id, range = statsRoute().range) =>
	`#/statistiche${kind === 'server' ? '' : `/${kind}/${encodeURIComponent(id)}`}?r=${range}`
const link = (kind, id, text) => id ? `<a href="${href(kind, id)}">${text}</a>` : text

/* ---------- grafici: una serie, una tinta, tooltip nativo ---------- */

export function bars(data, { label, value = (d) => d.listens, tip, h = 140, every = 1, W = 1000 }) {
	if (!data.length) return '<div class="empty">Nessun ascolto nel periodo.</div>'
	const pad = 22, max = Math.max(1, ...data.map(value))
	const bw = W / data.length, gap = Math.min(2, bw * 0.2)
	const ticks = [max, Math.round(max / 2)].filter((v, i, a) => v > 0 && a.indexOf(v) === i)
	return `<svg viewBox="0 0 ${W} ${h + pad}" role="img" aria-label="grafico">
		${ticks.map((t) => { const y = h - (t / max) * (h - 8); return `<line class="grid" x1="0" x2="${W}" y1="${y}" y2="${y}"/><text x="${W}" y="${y - 3}" text-anchor="end">${num(t)}</text>` }).join('')}
		<line class="grid" x1="0" x2="${W}" y1="${h}" y2="${h}"/>
		${data.map((d, i) => {
			const v = value(d), bh = v ? Math.max(2, (v / max) * (h - 8)) : 0
			const x = i * bw + gap / 2, w = Math.max(1, bw - gap), r = Math.min(4, w / 2)
			return `<g><rect x="${i * bw}" y="0" width="${bw}" height="${h}" fill="transparent"><title>${esc(tip(d))}</title></rect>
				${bh ? `<path class="bar" d="M${x},${h} v${-(bh - r)} q0,${-r} ${r},${-r} h${w - 2 * r} q${r},0 ${r},${r} v${bh - r} z" pointer-events="none"/>` : ''}
				${i % every === 0 ? `<text x="${i * bw + bw / 2}" y="${h + 15}" text-anchor="middle">${esc(label(d, i))}</text>` : ''}</g>`
		}).join('')}
	</svg>`
}

/** `W` e' la larghezza del disegno: piu' stretto, testo piu' grande in un riquadro piccolo. */
export function pulseChart(p, h, W) {
	if (p.step === 'hour') return bars(p.data, {
		label: (d) => d.bucket.slice(11), every: Math.ceil(p.data.length / 12), h, W,
		tip: (d) => `${dlong.format(day(d.bucket.slice(0, 10)))}, ${d.bucket.slice(11)}:00: ${num(d.listens)} ascolti, ${hours(d.minutes)}`
	})
	const fmt = p.step === 'month' ? (d) => mlong.format(day(d.bucket)) : p.step === 'week' ? (d) => `settimana del ${dlong.format(day(d.bucket))}` : (d) => dlong.format(day(d.bucket))
	const lab = p.step === 'month' ? (d) => day(d.bucket).toLocaleDateString('it-IT', { month: 'short', timeZone: 'UTC' }) : (d) => dshort.format(day(d.bucket))
	return bars(p.data, {
		label: lab, every: Math.ceil(p.data.length / 12), h, W,
		tip: (d) => `${fmt(d)}: ${num(d.listens)} ascolti, ${hours(d.minutes)}`
	})
}

function calendarChart(days) {
	const max = Math.max(1, ...days.map((d) => d.listens)), c = 13, g = 3
	const weeks = Math.ceil(days.length / 7)
	const level = (n) => n === 0 ? 0 : Math.min(4, 1 + Math.floor((n / max) * 3.999))
	const OP = [0, .28, .5, .75, 1]
	let months = '', last = ''
	days.forEach((d, i) => {
		const m = d.day.slice(0, 7)
		if (i % 7 === 0 && m !== last) { last = m; months += `<text x="${28 + Math.floor(i / 7) * (c + g)}" y="9">${day(m).toLocaleDateString('it-IT', { month: 'short', timeZone: 'UTC' })}</text>` }
	})
	return `<div class="cal"><svg viewBox="0 0 ${28 + weeks * (c + g)} ${16 + 7 * (c + g)}" role="img" aria-label="calendario degli ascolti">
		${months}
		${['lun', '', 'mer', '', 'ven', '', 'dom'].map((t, i) => t ? `<text x="0" y="${16 + i * (c + g) + 10}">${t}</text>` : '').join('')}
		${days.map((d, i) => `<rect x="${28 + Math.floor(i / 7) * (c + g)}" y="${16 + (i % 7) * (c + g)}" width="${c}" height="${c}" rx="3"
			fill="${level(d.listens) ? 'var(--accent)' : 'var(--cell)'}" fill-opacity="${level(d.listens) ? OP[level(d.listens)] : 1}"><title>${dlong.format(day(d.day))}: ${num(d.listens)} ascolti</title></rect>`).join('')}
	</svg></div>`
}

/* ---------- pezzi ---------- */

const tiles = (o) => `<div class="tiles">
	<div class="tile"><b>${num(o.listens)}</b><span>ascolti</span></div>
	<div class="tile"><b>${hours(o.minutes)}</b><span>di musica</span></div>
	<div class="tile"><b>${num(o.tracks)}</b><span>brani</span></div>
	<div class="tile"><b>${num(o.artists)}</b><span>artisti</span></div>
	<div class="tile"><b>${num(o.albums)}</b><span>album</span></div>
</div>
${o.undated ? `<p class="muted small" style="margin:10px 0 0">${num(o.undated)} ascolti arrivano dai totali di prima dello storico: contano in "Sempre", ma senza data non entrano nei periodi e nei grafici.</p>` : ''}`

function rankList(items, kind) {
	if (!items.length) return '<div class="empty">Niente in questo periodo.</div>'
	const max = items[0].listens
	return `<ol class="rank">${items.map((e) => `<li>
		<span class="n">${e.rank}</span>
		${kind === 'track' ? cover(e.cover) : link(kind, e.id, cover(e.cover, kind === 'artist'))}
		<div class="what">
			<div>${kind === 'track' ? esc(e.name) : link(kind, e.id, esc(e.name))}</div>
			${e.sub ? `<div class="muted small">${link('artist', e.subId, esc(e.sub))}</div>` : ''}
			<div class="meter" style="width:${(e.listens / max) * 100}%"></div>
		</div>
		<span class="count" title="${hours(e.minutes)}${e.users > 1 ? ` · ${e.users} ascoltatori` : ''}">${num(e.listens)}</span>
	</li>`).join('')}</ol>`
}

const tops = (t) => `<div class="cols">
	<section><h2>Brani</h2>${rankList(t.tracks, 'track')}</section>
	<section><h2>Artisti</h2>${rankList(t.artists, 'artist')}</section>
	<section><h2>Album</h2>${rankList(t.albums, 'album')}</section>
</div>`

export function recentTable(rows, names) {
	if (!rows.length) return '<div class="empty">Nessun ascolto.</div>'
	return `<table><tbody>${rows.map((r) => `<tr>
		<td style="width:48px">${cover(r.cover)}</td>
		<td><div>${esc(r.title)}</div><div class="muted small">${link('artist', r.artistId, esc(r.artist))}</div></td>
		${names ? `<td class="small">${link('u', r.userId, esc(names.get(r.userId) ?? r.username ?? ''))}</td>` : ''}
		<td class="small muted">${r.client ? `<span class="chip">${esc(r.client)}</span>` : ''}${r.quality ? `<span class="chip">${QUALITY[r.quality] ?? esc(r.quality)}</span>` : ''}${r.source === 'plays' ? '<span class="chip">ultimo di molti</span>' : ''}</td>
		<td class="num small muted" title="${dt.format(r.at)}">${ago(r.at)}</td>
	</tr>`).join('')}</tbody></table>`
}

function numberOnes(n) {
	const table = (rows, fmt) => rows.length ? `<table><thead><tr><th></th><th>Artista</th><th>Brano</th><th class="num">ascolti</th></tr></thead><tbody>${rows.map((w) => `<tr>
		<td class="small muted" style="white-space:nowrap">${fmt(w.bucket)}</td>
		<td>${w.artist ? link('artist', w.artist.id, esc(w.artist.name)) + ` <span class="muted small">${num(w.artist.listens)}</span>` : ''}</td>
		<td>${w.track ? esc(w.track.name) + ` <span class="muted small">${num(w.track.listens)}</span>` : ''}</td>
		<td class="num muted">${num(w.listens)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nessun ascolto con data.</div>'
	return `<div class="cols">
		<section><h2>N.1 della settimana</h2>${table(n.weeks, (b) => dshort.format(day(b)))}</section>
		<section><h2>N.1 del mese</h2>${table(n.months, (b) => mlong.format(day(b)))}</section>
	</div>`
}

function clockCharts(c) {
	const WD = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica']
	return `<div class="cols">
		<section><h2>Ore del giorno</h2>${bars(c.hours.map((v, h) => ({ h, listens: v })), { label: (d) => d.h, every: 3, h: 110, tip: (d) => `${d.h}:00–${d.h}:59: ${num(d.listens)} ascolti` })}</section>
		<section><h2>Giorni della settimana</h2>${bars(c.weekdays.map((v, i) => ({ i, listens: v })), { label: (d) => WD[d.i].slice(0, 3), h: 110, tip: (d) => `${WD[d.i]}: ${num(d.listens)} ascolti` })}</section>
	</div>`
}

function milestonesList(ms, names) {
	if (!ms.length) return '<div class="empty">Ancora nessun traguardo.</div>'
	return `<table><tbody>${ms.map((m) => `<tr>
		<td style="width:48px">${cover(m.cover)}</td>
		<td>${m.kind === 'count' ? `<b>${num(m.n)}° ascolto</b>` : `Primo ascolto di <b>${link('artist', m.artistId, esc(m.artist))}</b>`}
			<div class="muted small">${esc(m.title)} — ${esc(m.artist)}${names ? ` · ${esc(names.get(m.userId) ?? '')}` : ''}</div></td>
		<td class="num small muted">${dt.format(m.at)}</td></tr>`).join('')}</tbody></table>`
}

function devicesBox(d) {
	const list = (rows, label = (x) => x) => rows.length ? `<table><tbody>${rows.map((r) => `<tr><td>${esc(label(r.name))}</td><td class="num">${num(r.listens)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">—</div>'
	return `<div class="cols">
		<section><h2>Client</h2>${list(d.clients)}</section>
		<section><h2>Qualità</h2>${list(d.qualities, (q) => QUALITY[q] ?? q)}</section>
		<section><h2>Da dove arriva l'ascolto</h2>${list(d.sources, (s) => SOURCE[s] ?? s)}
			<p class="muted small">"stream": il brano ha suonato abbastanza (la soglia è nelle impostazioni), pause escluse. Lo decide il server per ogni client, lo scrobble dei client non conta.</p></section>
	</div>`
}

/* ---------- viste ---------- */

function report(r, userId, nm) {
	const people = userId === undefined
		? `<section><h2>Utenti, ${RANGE_LABEL.all}</h2><div class="scroll"><table><thead><tr><th>Utente</th><th class="num">ascolti</th><th class="num">musica</th><th class="num">artisti</th><th>artista preferito</th><th class="num">ultimo</th></tr></thead><tbody>
			${r.people.map((p) => `<tr><td>${link('u', p.userId, esc(p.username))}</td><td class="num">${num(p.listens)}</td><td class="num">${hours(p.minutes)}</td><td class="num">${num(p.artists)}</td><td>${esc(p.topArtist ?? '—')}</td><td class="num small muted">${p.last ? ago(p.last) : '—'}</td></tr>`).join('')}
			</tbody></table></div></section>`
		: `<section><h2>In comune con gli altri</h2>${r.people.length ? `<table><thead><tr><th>Utente</th><th class="num">affinità</th><th>artisti in comune</th></tr></thead><tbody>
			${r.people.map((p) => `<tr><td>${link('u', p.userId, esc(p.username))}</td><td class="num">${p.affinity}%</td><td class="small">${p.shared.map((a) => link('artist', a.id, esc(a.name))).join(', ') || '<span class="muted">nessuno</span>'}</td></tr>`).join('')}
			</tbody></table><p class="muted small">Affinità: quota di artisti in comune fra i ${num(r.affinityArtists)} più ascoltati di ciascuno.</p>` : '<div class="empty">Nessun altro ascoltatore.</div>'}</section>`
	return `
		<section><h2>${userId === undefined ? 'Tutto il server' : esc(nm.get(userId))}, ${esc(rangeLabel(r.range))}</h2>
			${tiles(r.overview)}
			${userId !== undefined ? `<p class="small" style="margin:12px 0 0">Esporta tutti gli ascolti: <a class="accent" href="api/stats/export/${userId}.csv">CSV</a> · <a class="accent" href="api/stats/export/${userId}.json">JSON</a></p>` : ''}
		</section>
		<section><h2>Andamento</h2>${pulseChart(r.pulse)}</section>
		${tops(r.top)}
		<section><h2>Ultimo anno</h2>${calendarChart(r.calendar)}</section>
		${clockCharts(r.clock)}
		${numberOnes(r.numberOnes)}
		${devicesBox(r.devices)}
		<div class="cols">
			<section><h2>Ultimi ascolti</h2>${recentTable(r.recent, userId === undefined ? nm : null)}</section>
			<section><h2>Traguardi</h2>${milestonesList(r.milestones, userId === undefined ? nm : null)}</section>
		</div>
		${people}`
}

function entityView(e, nm) {
	const listeners = e.listeners.length ? `<table><thead><tr><th>Utente</th><th class="num">ascolti</th>${e.kind === 'artist' ? '<th class="num">settimane al n.1</th>' : ''}</tr></thead><tbody>
		${e.listeners.map((l) => `<tr><td>${link('u', l.userId, esc(l.username))}</td><td class="num">${num(l.listens)}</td>${e.kind === 'artist' ? `<td class="num">${num(l.weeksAtOne)}</td>` : ''}</tr>`).join('')}</tbody></table>` : '<div class="empty">Nessuno nel periodo.</div>'
	return `
		<section><div class="entity">
			${e.cover ? `<img class="big" src="${esc(thumb(e.cover, 250))}" alt="" style="${e.kind === 'artist' ? 'border-radius:50%' : ''}">` : ''}
			<div style="flex:1;min-width:min(240px,100%)">
				<div class="muted small">${e.kind === 'artist' ? 'Artista' : 'Album'}${e.artist ? ` di ${link('artist', e.artistId, esc(e.artist))}` : ''}</div>
				<h3 class="title">${esc(e.name)}</h3>
				<p class="muted small" style="margin:4px 0 12px">${e.first ? `Primo ascolto: ${dt.format(e.first.at)}, ${esc(e.first.username ?? '')} con «${esc(e.first.title)}»` : 'Nessun ascolto con data.'}
					${e.weeksAtOne ? ` · ${num(e.weeksAtOne)} settimane al n.1 del server` : ''}</p>
				${tiles(e.overview)}
			</div>
		</div></section>
		<section><h2>Andamento, ${esc(rangeLabel(e.range))}</h2>${pulseChart(e.pulse)}</section>
		<div class="cols">
			<section><h2>Chi lo ascolta</h2>${listeners}</section>
			<section><h2>Brani</h2>${rankList(e.top.tracks, 'track')}</section>
			${e.kind === 'artist' ? `<section><h2>Album</h2>${rankList(e.top.albums, 'album')}</section>` : ''}
		</div>
		<section><h2>Ultimi ascolti</h2>${recentTable(e.recent, nm)}</section>`
}

/** Le schede "in ascolto ora". L'avanzamento e' stimato dall'ora dello stream. */
export function liveCards(list) {
	if (!list.length) return '<div class="empty">Nessuno sta ascoltando.</div>'
	return `<div class="live">${list.map((p) => {
		const elapsed = Math.min(p.duration, Math.round((Date.now() - p.start) / 1000))
		return `<div class="np" data-start="${p.start}" data-duration="${p.duration}">
			${p.cover ? `<img class="cover" src="${esc(thumb(p.cover, 120))}" alt="">` : '<span class="cover"></span>'}
			<div style="min-width:0">
				<div class="who">${link('u', p.userId, esc(p.username))}</div>
				<div class="ellipsis"><b>${esc(p.title)}</b></div>
				<div class="muted small ellipsis">${link('artist', p.artistId, esc(p.artist))} — ${link('album', p.albumId, esc(p.album))}</div>
				<div class="prog"><i style="width:${(elapsed / p.duration) * 100}%"></i></div>
				<div class="small muted">${mmss(elapsed)} / ${mmss(p.duration)} (stima)
					${p.client ? `<span class="chip">${esc(p.client)}</span>` : ''}${p.device ? `<span class="chip" title="credenziale">${esc(p.device)}</span>` : ''}
					<span class="chip">${QUALITY[p.quality] ?? esc(p.quality)}</span><span class="chip">${p.from === 'cache' ? 'dalla cache' : 'dal catalogo'}</span>
					${p.ip ? `<span class="chip">${esc(p.ip)}</span>` : ''}</div>
			</div></div>`
	}).join('')}</div>`
}

/** La vista "Statistiche": barra con utente e periodo, poi il resto. */
export function statsToolbar(users) {
	const r = statsRoute()
	const custom = customRange(r.range)
	const iso = (d) => d.toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' })
	const today = iso(new Date()), monthAgo = iso(new Date(Date.now() - 29 * 86_400_000))
	const options = users.slice().sort((a, b) => a.username.localeCompare(b.username))
		.map((u) => `<option value="${u.userId}" ${r.kind === 'u' && String(u.userId) === r.id ? 'selected' : ''}>${esc(u.username)} (${num(u.listens)})</option>`).join('')
	return `<div class="toolbar">
		<select id="stats-who" aria-label="Utente"><option value="">Tutto il server</option>${options}</select>
		<div class="seg" role="group" aria-label="Periodo">${Object.entries({ today: 'Oggi', '7d': '7 giorni', '30d': '30 giorni', '365d': '12 mesi', all: 'Sempre' })
			.map(([k, v]) => `<a class="${k === r.range ? 'on' : ''}" href="${href(r.kind, r.id, k)}">${v}</a>`).join('')}</div>
		<form id="stats-custom" class="seg custom${custom ? ' on' : ''}" aria-label="Periodo personalizzato">
			<input type="date" name="from" value="${custom?.[0] ?? monthAgo}" max="${today}" required aria-label="Dal">
			<input type="date" name="to" value="${custom?.[1] ?? today}" max="${today}" required aria-label="Al">
			<button>Personalizzato</button>
		</form>
	</div>`
}

export async function statsView(users) {
	const r = statsRoute()
	const nm = new Map(users.map((u) => [u.userId, u.username]))
	if (r.kind === 'u') return report(await statsApi(`/user/${r.id}?range=${r.range}`), Number(r.id), nm)
	if (r.kind === 'artist' || r.kind === 'album') return entityView(await statsApi(`/${r.kind}/${encodeURIComponent(r.id)}?range=${r.range}`), nm)
	return report(await statsApi(`/server?range=${r.range}`), undefined, nm)
}

export const statsHref = href
