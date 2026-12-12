<script lang="ts">
	import { onMount } from 'svelte'
	import { wrapped, playSnippet, muteSnippet, ensureTopSongs, type Era } from '../lib/wrapped.svelte.ts'
	import { shareStory, type Story } from '../lib/wrapped-share.ts'
	import { popOverlay } from '../lib/router.svelte.ts'
	import { me } from '../lib/me.svelte.ts'
	import { toast } from '../lib/toast.svelte.ts'
	import { t, lang } from '../lib/i18n.ts'
	import Cover from './Cover.svelte'
	import Icon from './Icon.svelte'
	import Equalizer from './Equalizer.svelte'

	/* Wrapped a tutto schermo, come Spotify 2026 (owner 12/12/2026, dai 31 fotogrammi che ha
	 * mandato): storie verticali che si scorrono in su, una barra che avanza e passa alla
	 * prossima, uno spezzone dei propri brani sotto, "Condividi questa storia". */

	const w = wrapped.data!
	const top = w.songs[0]
	const artist = w.artists[0]
	const genres = w.genres.top.filter((g) => g.songs.length)
	const n = (x: number) => x.toLocaleString(lang)

	type Id = 'intro' | 'opened' | 'minutes' | 'age' | 'genreCount' | 'genres' | 'chemistry' | 'status' | 'songs' | 'playlist' | 'song1' | 'artists' | 'artist1' | 'whew' | 'summary'
	const stories: Id[] = [
		'intro',
		'opened',
		'minutes',
		...(w.age ? (['age'] as const) : []),
		...(genres.length ? (['genreCount', 'genres'] as const) : []),
		'chemistry',
		'status',
		'songs',
		'playlist',
		'song1',
		'artists',
		'artist1',
		'whew',
		'summary'
	]
	/** how long a story stays, in stories (`storyMs`, a setting); 0 = it waits for a tap or a swipe */
	const STORY = w.storyMs ?? 10_000
	const LENGTH: Partial<Record<Id, number>> = { minutes: 1.3, opened: 0.8, genreCount: 0.8, chemistry: 0.8, whew: 0.8, summary: 0 }

	let index = $state(0)
	let progress = $state(0)
	let answered = $state<'younger' | 'same' | 'older' | undefined>()
	let genre = $state(0)
	let genreSong = $state(0)
	let more = $state(false)
	let added = $state(false)
	let hint = $state(false)
	let scroller: HTMLDivElement

	const current = $derived(stories[index]!)
	const waits = $derived(LENGTH[current] === 0 || (current === 'age' && !!w.age?.last && !answered) || (current === 'songs' && more))

	const songOf = (name: string) => w.songs.find((s) => s.artist.toLowerCase().includes(name.toLowerCase()))?.id
	const SNIPPET: Record<Id, () => string | undefined> = {
		intro: () => top?.id,
		opened: () => top?.id,
		minutes: () => w.songs[1]?.id,
		age: () => w.songs[2]?.id,
		genreCount: () => genres[0]?.songs[0],
		genres: () => genres[genre]?.songs[genreSong % (genres[genre]?.songs.length || 1)],
		chemistry: () => w.songs[3]?.id,
		status: () => w.songs[3]?.id,
		songs: () => top?.id,
		playlist: () => w.songs[4]?.id,
		song1: () => top?.id,
		artists: () => (artist && songOf(artist.name)) ?? w.songs[1]?.id,
		artist1: () => (artist && songOf(artist.name)) ?? w.songs[1]?.id,
		whew: () => top?.id,
		summary: () => top?.id
	}
	$effect(() => playSnippet(SNIPPET[current]()))
	const playing = $derived(w.songs.find((s) => s.id === wrapped.song))

	// the bar at the bottom fills, then the next story comes up
	$effect(() => {
		const length = (LENGTH[current] ?? 1) * STORY
		progress = 0
		if (waits) return
		const start = performance.now()
		let raf = requestAnimationFrame(function tick(now) {
			progress = Math.min(1, (now - start) / length)
			if (progress < 1) raf = requestAnimationFrame(tick)
			else go(index + 1)
		})
		return () => cancelAnimationFrame(raf)
	})

	function go(i: number) {
		if (i < 0 || i >= stories.length) return
		scroller.scrollTo({ top: i * scroller.clientHeight, behavior: 'smooth' })
	}

	function onscroll() {
		const i = Math.round(scroller.scrollTop / scroller.clientHeight)
		if (i !== index) {
			index = i
			hint = false
			more = false
		}
	}

	onMount(() => {
		const key = (e: KeyboardEvent) => {
			if (e.key === 'Escape') popOverlay()
			else if (e.key === 'ArrowDown' || e.key === ' ') (e.preventDefault(), go(index + 1))
			else if (e.key === 'ArrowUp') (e.preventDefault(), go(index - 1))
		}
		addEventListener('keydown', key)
		// the first story is to be read first: "swipe up" only after a while (owner 12/12)
		const off = setTimeout(() => (hint = index === 0), Math.min(5000, STORY / 2))
		return () => (removeEventListener('keydown', key), clearTimeout(off))
	})

	/** A number that counts up to its value each time its story comes, like Spotify's. */
	function count(node: HTMLElement, p: { to: number; on: boolean }) {
		let raf = 0
		const run = ({ to, on }: { to: number; on: boolean }) => {
			cancelAnimationFrame(raf)
			if (!on || matchMedia('(prefers-reduced-motion: reduce)').matches) return void (node.textContent = n(to))
			const start = performance.now()
			raf = requestAnimationFrame(function tick(now) {
				const k = Math.min(1, (now - start) / 1600)
				node.textContent = n(Math.round(to * (1 - (1 - k) ** 3)))
				if (k < 1) raf = requestAnimationFrame(tick)
			})
		}
		run(p)
		return { update: run, destroy: () => cancelAnimationFrame(raf) }
	}

	/* ---------- words ---------- */

	const adjective = (m: number) => (m < 3000 ? t('Niente male') : m < 10_000 ? t('Notevole') : m < 25_000 ? t('Stupendo') : t('Leggendario'))

	function era(e: Era) {
		if (lang === 'en') return `${{ early: 'early', mid: 'mid', late: 'late' }[e.part]} ${e.decade >= 2000 ? e.decade : String(e.decade).slice(2)}s`
		return `${{ early: 'primi anni', mid: 'metà anni', late: 'fine anni' }[e.part]} ${e.decade >= 2000 ? e.decade : `'${String(e.decade).slice(2)}`}`
	}

	const STATUS = {
		married: { emoji: '🍒', title: 'Matrimonio', line: "Fai sul serio: il {0}% dei tuoi giorni d'ascolto è andato allo stesso artista." },
		situationship: { emoji: '💌', title: 'Situationship', line: 'Niente promesse, ma tornavi sempre lì: il {0}% dei tuoi ascolti erano gli stessi 20 brani.' },
		serial: { emoji: '💘', title: 'Cuore seriale', line: 'Un nuovo amore quasi ogni mese: il tuo artista n.1 è cambiato {0} volte.' },
		single: { emoji: '🍀', title: 'Single e in giro', line: 'Sempre in cerca: il {0}% dei brani li hai ascoltati una volta sola.' },
		complicated: { emoji: '🔐', title: 'È complicato', line: '{0} generi diversi e nessuno ti ha preso del tutto.' },
		steady: { emoji: '🔭', title: 'Storia seria', line: 'Niente colpi di testa: il tuo artista n.1 ha avuto il {0}% dei tuoi minuti.' }
	} as const
	const status = STATUS[w.status.key]

	const PLACE = {
		night: 'Un parcheggio vuoto alle 3 di notte, finestrini giù',
		commute: 'Il treno delle 7:12, in ritardo come sempre',
		desk: 'Una scrivania con troppe schede aperte',
		kitchen: 'Una festa in cucina, perché in salotto non balla nessuno',
		dawn: "Un taxi all'alba dopo la serata migliore dell'anno",
		couch: 'Un divano, le cuffie e nessuna voglia di uscire'
	} as const

	const title = (g: string) => g.replace(/\b\p{L}/gu, (c) => c.toUpperCase())
	const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(lang, { day: 'numeric', month: 'long' })
	const fan = (f?: { first: true } | { top: number }) => (!f ? '' : 'first' in f ? t('Il suo fan n.1 su yG Music') : t('Top {0}% dei suoi fan su yG Music', f.top))
	const ageTitle = () => {
		const last = w.age?.last
		if (!last || last.age === w.age!.age) return t('Dove eri rimasto')
		return w.age!.age > last.age ? t('Quanti anni in più') : t('Un tuffo nella giovinezza')
	}

	async function addPlaylist() {
		if (added) return
		await ensureTopSongs().then(
			() => ((added = true), toast(t('Aggiunta alla tua libreria'))),
			() => toast(t('Non è stato possibile creare la playlist'))
		)
	}

	/* ---------- sharing ---------- */

	const VIOLET = ['#3b2bd9', '#7a5cff', '#c6f04a']
	const AURORA = ['#e2452f', '#2fb36b', '#3a5bff']
	function storyOf(id: Id, card = 0): Story {
		switch (id) {
			case 'minutes':
				return { colors: AURORA, ink: '#cdf564', kicker: adjective(w.minutes), big: n(w.minutes), lines: [t('minuti ascoltati')] }
			case 'age':
				return { colors: VIOLET, ink: '#a6a0ff', kicker: t("La tua età d'ascolto"), big: String(w.age!.age), lines: [t('La tua musica arriva soprattutto dai {0}.', era(w.age!.era))] }
			case 'genres':
				return { colors: AURORA, ink: '#f4806b', kicker: t('I tuoi generi top'), list: genres.map((g) => title(g.name)) }
			case 'status':
				return { colors: ['#e2452f', '#5b2bd9'], ink: '#fff', kicker: t('Il tuo stato sonoro'), big: t(status.title), lines: [t(status.line, w.status.figure)] }
			case 'songs':
				return { colors: AURORA, ink: '#f4806b', kicker: t('I tuoi brani top'), list: w.songs.slice(0, 5).map((s) => s.title), image: top?.cover }
			case 'song1':
				return { colors: AURORA, ink: '#f4806b', kicker: t('La tua canzone n.1'), big: top?.title, lines: [top?.artist ?? '', t("L'hai ascoltata {0} volte.", top?.plays ?? 0)], image: top?.cover }
			case 'artists':
				return { colors: VIOLET, ink: '#a6a0ff', kicker: t('I tuoi artisti top'), list: w.artists.slice(0, 5).map((a) => a.name), image: artist?.cover, round: true }
			case 'artist1':
				return { colors: VIOLET, ink: '#a6a0ff', kicker: t('Il tuo artista n.1'), big: artist?.name, lines: [t('{0} minuti insieme', n(artist?.minutes ?? 0)), fan(artist?.fan)], image: artist?.cover, round: true }
			case 'summary':
				if (card === 1)
					return {
						colors: VIOLET, ink: '#fff', kicker: t('I tuoi momenti top'), image: artist?.cover,
						pairs: [[t('Artista top'), artist?.name ?? ''], [t('Brano top'), top?.title ?? ''], [t('Album top'), w.album?.name ?? ''], [t('Minuti ascoltati'), n(w.minutes)]]
					}
				if (card === 2)
					return {
						colors: ['#2fb36b', '#3a5bff'], ink: '#fff', kicker: t('Il tuo io musicale'),
						pairs: [[t("Età d'ascolto"), String(w.age?.age ?? '—')], [t('Stato sonoro'), t(status.title)], [t("Luogo d'ascolto"), t(PLACE[w.place])]]
					}
				return {
					colors: AURORA, ink: '#fff', kicker: t('Il tuo anno in musica'), image: artist?.cover,
					pairs: [[t('Artista top'), artist?.name ?? ''], [t('Brano top'), top?.title ?? ''], [t('Minuti ascoltati'), n(w.minutes)], [t('Genere top'), genres[0] ? title(genres[0].name) : '—']]
				}
			default:
				return { colors: VIOLET, ink: '#a6a0ff', big: `Wrapped ${w.year}` }
		}
	}
	const SHARED: Id[] = ['minutes', 'age', 'genres', 'status', 'songs', 'song1', 'artists', 'artist1']
	let card = $state(0)
</script>

<div class="wrapped" role="dialog" aria-modal="true" aria-label="Wrapped {w.year}">
	<div class="phone">
		<header>
			<button class="icon" onclick={popOverlay} aria-label={t('Chiudi')}><Icon name="back" size={20} /></button>
			{#if playing}
				<span class="pill"><Equalizer />{playing.title} · {playing.artist}</span>
			{:else}
				<img class="logo" src="/brand/logo.png" alt="yG Music" width="28" height="28" />
			{/if}
			<button class="icon" onclick={() => muteSnippet(!wrapped.muted)} aria-label={wrapped.muted ? t('Attiva audio') : t('Disattiva audio')}><Icon name={wrapped.muted ? 'mute' : 'volume'} size={20} /></button>
		</header>

		<div class="stories" bind:this={scroller} {onscroll}>
			{#each stories as id, i (id)}
				<section class="story {id}" class:on={i === index}>
					{#if id === 'intro'}
						<div class="arcs"></div>
						<div class="center"><h1 class="lav">{t('Allacciate le cinture, {0}', me.name)}</h1></div>
						{#if hint && i === index}<p class="hint"><span class="dot"></span>{t('Scorri in su per continuare')}</p>{/if}
					{:else if id === 'opened'}
						<div class="arcs"></div>
						<div class="center">
							<p class="stat lav" use:count={{ to: Math.max(w.opened, 1), on: i === index }}></p>
							<p>{w.opened === 1 ? t('persona ha aperto il suo Wrapped.') : t('persone hanno aperto il loro Wrapped.')}</p>
							<p class="dim">{t('Tocca a te.')}</p>
						</div>
					{:else if id === 'minutes'}
						<div class="aurora"></div>
						<div class="center lime">
							{#if i !== index || progress < 0.4}
								<h1>{t('Hai ascoltato tanto quest\'anno')}</h1>
								<p class="dim">{t('Abbiamo tenuto il conto.')}</p>
							{:else}
								<p class="kicker">{adjective(w.minutes)}</p>
								<p class="huge" use:count={{ to: w.minutes, on: i === index }}></p>
								<p class="kicker big">{t('minuti ascoltati')}</p>
							{/if}
						</div>
					{:else if id === 'age' && w.age}
						<div class="arcs"></div>
						<div class="center lav">
							{#if w.age.last && !answered}
								<h2>{t("La tua età d'ascolto l'anno scorso era")}</h2>
								<p class="huge" use:count={{ to: w.age.last.age, on: i === index }}></p>
								<p class="dim">{t('E quest\'anno?')}</p>
								<div class="choices">
									<button onclick={() => (answered = 'younger')}>{t('Più bassa')}</button>
									<button onclick={() => (answered = 'same')}>{t('Uguale')}</button>
									<button onclick={() => (answered = 'older')}>{t('Più alta')}</button>
								</div>
							{:else}
								<h2>{w.age.last ? ageTitle() : t("La tua età d'ascolto quest'anno")}</h2>
								<p class="huge" use:count={{ to: w.age.age, on: i === index }}></p>
								<p class="line">
									{#if w.age.last}{t('La tua musica si è spostata dai {0} ai {1}.', era(w.age.last.era), era(w.age.era))}
									{:else}{t('La tua musica arriva soprattutto dai {0}.', era(w.age.era))}{/if}
								</p>
							{/if}
						</div>
					{:else if id === 'genreCount'}
						<div class="aurora red"></div>
						<div class="center salmon">
							<p class="huge" use:count={{ to: w.genres.count, on: i === index }}></p>
							<h1>{t('generi diversi in un anno')}</h1>
							<p class="dim">{t('Le tue orecchie hanno fatto parecchia strada.')}</p>
						</div>
					{:else if id === 'genres'}
						<div class="aurora red"></div>
						<div class="list salmon">
							<h2>{t('I tuoi generi top')}</h2>
							<ol class="genres">
								{#each genres as g, k (g.name)}
									<li>
										<button class:sel={genre === k} onclick={() => (genre === k ? genreSong++ : ((genre = k), (genreSong = 0)))}>
											<span class="num">{k + 1}</span>
											<span class="name">{title(g.name)}{#if genre === k}<small>{t('Tocca per cambiare brano')}</small>{/if}</span>
											{#if genre === k}<Equalizer />{:else}<Icon name="play" size={14} />{/if}
										</button>
									</li>
								{/each}
							</ol>
						</div>
					{:else if id === 'chemistry'}
						<div class="glow"></div>
						<div class="floaters" aria-hidden="true"><span>🔐</span><span>🔭</span><span>🍀</span><span>🍒</span><span>💌</span></div>
						<div class="center lav">
							<h1>{t('Tu e la tua musica avete avuto chimica')}</h1>
							<p class="dim">{t('Allora, qual è il tuo stato sonoro?')}</p>
						</div>
					{:else if id === 'status'}
						<div class="glow"></div>
						<div class="center">
							<p class="kicker dim">{t('Il tuo stato sonoro')}</p>
							<h1 class="statusTitle">{t(status.title)}</h1>
							<p class="emoji" aria-hidden="true">{status.emoji}</p>
							<p class="line">{t(status.line, w.status.figure)}</p>
						</div>
					{:else if id === 'songs'}
						<div class="aurora red"></div>
						<div class="list salmon">
							<h2>{t('I tuoi brani top')}</h2>
							<ol class="rows" class:more>
								{#each w.songs.slice(0, more ? 20 : 5) as s, k (s.id)}
									<li><span class="num">{k + 1}</span><span class="art"><Cover src={s.cover} size={120} /></span><span class="txt"><b>{s.title}</b><small>{s.artist}</small></span></li>
								{/each}
							</ol>
						</div>
					{:else if id === 'playlist'}
						<div class="aurora"></div>
						<div class="center salmon">
							<h1 class="huge2">{t('I tuoi brani top')}</h1>
							<p class="year">{w.year}</p>
							<h2>{t('Ecco, tutti i tuoi brani preferiti in una playlist')}</h2>
							<button class="pillbtn" onclick={addPlaylist} disabled={added}>{added ? t('Aggiunta alla tua libreria') : t('Aggiungi alla tua libreria')}</button>
						</div>
					{:else if id === 'song1' && top}
						<div class="aurora red"></div>
						<div class="center salmon">
							<p class="kicker">{t('La tua canzone n.1')}</p>
							<div class="bigart"><Cover src={top.cover} size={600} /></div>
							<h1>{top.title}</h1>
							<p class="dim">{top.artist}</p>
							<p class="line">{t("L'hai ascoltata {0} volte.", top.plays)} {t('La prima volta il {0}.', day(top.first))}</p>
						</div>
					{:else if id === 'artists'}
						<div class="glow"></div>
						<div class="list lav">
							<h2>{t('I tuoi artisti top')}</h2>
							<div class="collage">
								{#each w.artists.slice(0, 5) as a, k (a.id)}<span class="c c{k}"><Cover src={a.cover} size={300} round placeholder="artist" /></span>{/each}
							</div>
							<ol class="names">{#each w.artists.slice(0, 5) as a, k (a.id)}<li>{k + 1} <b>{a.name}</b></li>{/each}</ol>
						</div>
					{:else if id === 'artist1' && artist}
						<div class="glow"></div>
						<div class="center lav">
							<p class="kicker">{t('Il tuo artista n.1')}</p>
							<div class="bigart round"><Cover src={artist.cover} size={600} round placeholder="artist" /></div>
							<h1>{artist.name}</h1>
							<p class="line">{t('{0} minuti insieme', n(artist.minutes))}</p>
							{#if artist.fan}<p class="badge">{fan(artist.fan)}</p>{/if}
						</div>
					{:else if id === 'whew'}
						<div class="arcs"></div>
						<div class="center lav">
							<h1>{t('Uff, che anno')}</h1>
							<p class="dim">{t('Adesso goditi la gloria.')}</p>
						</div>
					{:else if id === 'summary'}
						<div class="cards" onscroll={(e) => (card = Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
							<article class="card aur">
								<h3>{t('Il tuo anno in musica')}</h3>
								<div class="hero"><Cover src={artist?.cover} size={300} placeholder="artist" /></div>
								<div class="grid">
									<div><small>{t('Artisti top')}</small>{#each w.artists.slice(0, 5) as a, k (a.id)}<p>{k + 1} {a.name}</p>{/each}</div>
									<div><small>{t('Brani top')}</small>{#each w.songs.slice(0, 5) as s, k (s.id)}<p>{k + 1} {s.title}</p>{/each}</div>
									<div><small>{t('Minuti ascoltati')}</small><b>{n(w.minutes)}</b></div>
									<div><small>{t('Genere top')}</small><b>{genres[0] ? title(genres[0].name) : '—'}</b></div>
								</div>
							</article>
							<article class="card vio">
								<h3>{t('I tuoi momenti top')}</h3>
								<div class="hero trio">
									<Cover src={artist?.cover} size={300} placeholder="artist" /><Cover src={top?.cover} size={300} /><Cover src={w.songs[1]?.cover} size={300} />
								</div>
								<div class="grid">
									<div><small>{t('Artista top')}</small><b>{artist?.name}</b>{#if artist?.fan}<p>{fan(artist.fan)}</p>{/if}</div>
									<div><small>{t('Brano top')}</small><b>{top?.title}</b><p>{t('{0} ascolti', top?.plays ?? 0)}</p></div>
									{#if w.album}<div><small>{t('Album top')}</small><b>{w.album.name}</b><p>{t('{0} minuti', n(w.album.minutes))}</p></div>{/if}
								</div>
							</article>
							<article class="card grn">
								<h3>{t('Il tuo io musicale')}</h3>
								<div class="hero"><span class="avatar">{#if me.avatar}<img src={me.avatar} alt="" />{:else}{me.name.slice(0, 1).toUpperCase()}{/if}</span></div>
								<div class="grid">
									{#if w.age}<div><small>{t("Età d'ascolto")}</small><b>{w.age.age}</b></div>{/if}
									<div><small>{t('Stato sonoro')}</small><b>{t(status.title)}</b></div>
									<div class="wide"><small>{t("Luogo d'ascolto")}</small><b>{t(PLACE[w.place])}</b></div>
								</div>
							</article>
						</div>
						<div class="dots">{#each [0, 1, 2] as k (k)}<i class:on={card === k}></i>{/each}</div>
					{/if}
				</section>
			{/each}
		</div>

		<footer>
			{#if index < stories.length - 1}<button class="next" onclick={() => go(index + 1)} aria-label={t('Avanti|storia')}><small>{t('Avanti|storia')}</small><Icon name="down" size={18} /></button>{/if}
			{#if current === 'summary'}
				<button class="pillbtn" onclick={() => shareStory(storyOf('summary', card), `wrapped-${w.year}`)}>{t('Condividi')}</button>
			{:else if SHARED.includes(current)}
				<button class="pillbtn" onclick={() => shareStory(storyOf(current), `wrapped-${w.year}-${current}`)}>{t('Condividi questa storia')}</button>
			{/if}
			{#if current === 'songs'}<button class="top20" onclick={() => (more = !more)}>TOP<br />{more ? 5 : 20}</button>{/if}
			{#if !waits}<span class="bar" style:--p={progress}></span>{/if}
		</footer>
	</div>
</div>

<style>
	.wrapped { position: fixed; inset: 0; z-index: 90; background: #000; display: flex; justify-content: center; color: #fff; }
	.phone { position: relative; width: 100%; max-width: 460px; height: 100%; background: #121212; overflow: hidden; }
	header { position: absolute; z-index: 3; inset: 0 0 auto; display: flex; align-items: center; justify-content: space-between; padding: calc(env(safe-area-inset-top) + 10px) 12px 0; }
	.icon { width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; background: rgb(0 0 0 / 0.35); color: #fff; }
	.logo { border-radius: 50%; }
	.pill { display: inline-flex; align-items: center; gap: 6px; max-width: 64%; padding: 6px 12px; border-radius: 999px; background: rgb(0 0 0 / 0.45); font-size: 12px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.pill :global(.eq i) { background: #fff; }

	.stories { height: 100%; overflow-y: auto; scroll-snap-type: y mandatory; scrollbar-width: none; overscroll-behavior: contain; }
	.stories::-webkit-scrollbar { display: none; }
	.story { position: relative; height: 100%; scroll-snap-align: start; scroll-snap-stop: always; overflow: hidden; display: flex; flex-direction: column; justify-content: center; }
	.center { position: relative; z-index: 1; padding: 0 28px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 10px; }
	.list { position: relative; z-index: 1; padding: 90px 22px 120px; height: 100%; display: flex; flex-direction: column; overflow-y: auto; }

	h1, h2, .huge, .huge2, .kicker, .stat, .year, .statusTitle, .genres .name, .rows b, .names b, .card h3, .card b {
		font-family: 'Unbounded', 'Plus Jakarta Sans', sans-serif; letter-spacing: -0.02em;
	}
	h1 { font-size: 27px; font-weight: 800; line-height: 1.1; margin: 0; }
	h2 { font-size: 21px; font-weight: 800; line-height: 1.15; margin: 0 0 8px; text-align: center; }
	.kicker { font-size: 19px; font-weight: 800; margin: 0; }
	.kicker.big { font-size: 26px; }
	.huge { font-size: clamp(56px, 18vw, 108px); font-weight: 900; line-height: 0.95; margin: 6px 0; }
	.huge2 { font-size: 42px; line-height: 1; }
	.year { font-size: 108px; font-weight: 900; margin: 0; line-height: 1; background: linear-gradient(120deg, #3a5bff, #9ef0ff 30%, #2fb36b 55%, #e2452f 80%); -webkit-background-clip: text; background-clip: text; color: transparent; }
	.stat { font-size: 34px; font-weight: 900; margin: 0; }
	.dim { opacity: 0.75; margin: 0; font-size: 14px; }
	.line { font-size: 15px; line-height: 1.45; margin: 4px 0 0; max-width: 340px; }
	.lav { color: #a6a0ff; }
	.lime { color: #cdf564; }
	.salmon { color: #f4806b; }
	.hint { position: absolute; z-index: 2; inset: 0; margin: 0; display: grid; place-content: center; justify-items: center; gap: 14px; background: rgb(0 0 0 / 0.7); font-weight: 700; animation: fade 0.4s; }
	.hint .dot { width: 44px; height: 44px; border-radius: 50%; border: 3px solid #fff; animation: up 1.2s ease-in-out infinite; }
	@keyframes up { from { transform: translateY(20px); opacity: 0.4; } to { transform: translateY(-20px); opacity: 1; } }
	@keyframes fade { from { opacity: 0; } }

	/* the backgrounds: blurred colour blobs drifting under everything (owner 12/12: "la sfocatura che
	   si muove"), a blurred aurora, a violet glow */
	.arcs { position: absolute; inset: 0; overflow: hidden; }
	.arcs::before, .arcs::after { content: ''; position: absolute; width: 85%; aspect-ratio: 1; border-radius: 50%; filter: blur(60px); opacity: 0.75; }
	.arcs::before { background: #5b4bff; left: -25%; top: -15%; animation: roam1 11s ease-in-out infinite alternate; }
	.arcs::after { background: #c6f04a; right: -30%; bottom: -20%; opacity: 0.45; animation: roam2 13s ease-in-out infinite alternate; }
	.arcs { background: radial-gradient(circle at 60% 55%, rgb(255 79 163 / 0.35), transparent 45%); }
	@keyframes roam1 { 50% { transform: translate(40%, 30%) scale(1.2); } to { transform: translate(10%, 70%) scale(0.9); } }
	@keyframes roam2 { 50% { transform: translate(-45%, -25%) scale(0.85); } to { transform: translate(-15%, -70%) scale(1.15); } }
	@keyframes breathe { to { transform: scale(1.08); opacity: 0.8; } }
	.aurora { position: absolute; inset: -20%; filter: blur(28px); background:
		radial-gradient(ellipse 40% 14% at 30% 18%, #3a5bff, transparent 70%),
		radial-gradient(ellipse 34% 10% at 62% 12%, #e2452f, transparent 70%),
		radial-gradient(ellipse 30% 9% at 20% 26%, #2fb36b, transparent 70%),
		radial-gradient(ellipse 45% 14% at 70% 86%, #8fe3ff, transparent 70%),
		radial-gradient(ellipse 36% 10% at 40% 92%, #e2452f, transparent 70%),
		radial-gradient(ellipse 30% 10% at 80% 78%, #2fb36b, transparent 70%);
		animation: drift 7s ease-in-out infinite alternate; }
	.aurora.red { filter: blur(34px) hue-rotate(-20deg); }
	@keyframes drift { 50% { transform: translate(-8%, 6%) rotate(-6deg) scale(1.1); } to { transform: translate(8%, -6%) rotate(10deg) scale(1.04); } }
	.glow { position: absolute; inset: 0; background: radial-gradient(circle at 50% 45%, #5b2bd9 0, #2a1670 35%, #121212 75%); animation: breathe 4s ease-in-out infinite alternate; }

	/* words and numbers come in one after another when their story arrives, like Spotify's */
	.story:not(.on) .center, .story:not(.on) .list, .story:not(.on) .cards { opacity: 0; }
	.story.on .center > *, .story.on .list > h2 { animation: rise 0.7s cubic-bezier(0.2, 0.8, 0.2, 1) both; }
	.story.on .center > :nth-child(2), .story.on .list > :nth-child(2) { animation-delay: 0.15s; }
	.story.on .center > :nth-child(3) { animation-delay: 0.3s; }
	.story.on .center > :nth-child(4) { animation-delay: 0.45s; }
	.story.on .center > :nth-child(5) { animation-delay: 0.6s; }
	.story.on .center > :nth-child(n + 6) { animation-delay: 0.75s; }
	.story.on h1, .story.on .huge, .story.on .huge2, .story.on .statusTitle, .story.on .year { animation-name: blurin; animation-duration: 0.9s; }
	.story.on .emoji { animation: pop 0.8s cubic-bezier(0.3, 1.6, 0.5, 1) 0.4s both, bob 3s ease-in-out 1.2s infinite alternate; }
	.story.on .bigart { animation: zoomin 1s cubic-bezier(0.2, 0.8, 0.2, 1) both; }
	.story.on li { animation: rise 0.6s cubic-bezier(0.2, 0.8, 0.2, 1) both; }
	.story.on li:nth-child(2) { animation-delay: 0.1s; } .story.on li:nth-child(3) { animation-delay: 0.2s; } .story.on li:nth-child(4) { animation-delay: 0.3s; } .story.on li:nth-child(5) { animation-delay: 0.4s; } .story.on li:nth-child(n + 6) { animation-delay: 0.5s; }
	.story.on .collage .c { animation: pop 0.7s cubic-bezier(0.3, 1.5, 0.5, 1) both; }
	.story.on .c1 { animation-delay: 0.12s; } .story.on .c2 { animation-delay: 0.24s; } .story.on .c3 { animation-delay: 0.36s; } .story.on .c4 { animation-delay: 0.48s; }
	.story.on .card { animation: rise 0.8s cubic-bezier(0.2, 0.8, 0.2, 1) both; }
	@keyframes rise { from { opacity: 0; transform: translateY(28px); } }
	@keyframes blurin { from { opacity: 0; filter: blur(14px); transform: scale(1.12); } }
	@keyframes zoomin { from { opacity: 0; transform: scale(0.8) rotate(-4deg); filter: blur(8px); } }
	@keyframes pop { from { opacity: 0; transform: scale(0.3); } }
	@keyframes bob { to { transform: translateY(-10px) rotate(6deg); } }

	.choices { display: grid; gap: 10px; width: 100%; margin-top: 18px; }
	.choices button, .pillbtn { border-radius: 999px; font-weight: 800; }
	.choices button { padding: 13px; background: #121212; color: #a6a0ff; border: 1px solid rgb(166 160 255 / 0.5); font-family: 'Unbounded', sans-serif; }
	.pillbtn { padding: 12px 22px; background: #fff; color: #000; font-size: 14px; }
	.pillbtn:disabled { opacity: 0.8; }

	.genres { list-style: none; margin: 14px 0 0; padding: 0; }
	.genres li { border-top: 1px solid rgb(255 255 255 / 0.25); }
	.genres li:last-child { border-bottom: 1px solid rgb(255 255 255 / 0.25); }
	.genres button { display: flex; align-items: center; gap: 12px; width: 100%; padding: 14px 4px; color: inherit; text-align: left; }
	.genres .num { font-size: 18px; font-weight: 700; width: 18px; }
	.genres .name { flex: 1; font-size: 22px; font-weight: 800; display: flex; flex-direction: column; }
	.genres .sel .name { color: #fff; font-size: 26px; }
	.genres small { font-family: 'Plus Jakarta Sans', sans-serif; font-size: 12px; font-weight: 600; color: #fff; }
	.genres :global(.eq i) { background: #fff; }

	.rows { list-style: none; margin: 10px 0 0; padding: 0; display: grid; gap: 8px; }
	.rows li { display: flex; align-items: center; gap: 12px; min-width: 0; }
	.rows .num { width: 18px; color: #fff; font-weight: 700; }
	.rows .art { width: 64px; flex: none; }
	.rows.more .art { width: 44px; }
	.rows .txt { display: flex; flex-direction: column; min-width: 0; flex: 1; }
	.rows small { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.rows b { font-size: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.rows small { color: #f4806b; opacity: 0.85; }

	.floaters span { position: absolute; z-index: 0; font-size: 72px; filter: drop-shadow(0 0 24px #e2452f) saturate(1.3); animation: float 5s ease-in-out infinite alternate; }
	.floaters span:nth-child(1) { top: 16%; left: 8%; }
	.floaters span:nth-child(2) { top: 12%; right: 10%; animation-delay: -1s; }
	.floaters span:nth-child(3) { bottom: 18%; left: 12%; animation-delay: -2s; }
	.floaters span:nth-child(4) { bottom: 12%; right: 12%; animation-delay: -3s; font-size: 96px; }
	.floaters span:nth-child(5) { bottom: 34%; left: 40%; animation-delay: -4s; font-size: 48px; }
	@keyframes float { to { transform: translateY(-18px) rotate(10deg); } }
	.statusTitle { font-size: 44px; color: rgb(255 255 255 / 0.85); }
	.emoji { font-size: 120px; margin: 6px 0; filter: drop-shadow(0 0 40px #e2452f); }

	.bigart { width: 62%; margin: 8px 0; }
	.bigart.round { border-radius: 50%; overflow: hidden; }
	.badge { margin: 6px 0 0; padding: 6px 12px; border-radius: 999px; background: rgb(166 160 255 / 0.2); font-weight: 700; font-size: 13px; }

	.collage { position: relative; height: 270px; margin: 12px 0; }
	.collage .c { position: absolute; border-radius: 50%; overflow: hidden; box-shadow: 0 6px 24px rgb(0 0 0 / 0.5); }
	.c0 { width: 46%; left: 4%; top: 0; } .c1 { width: 36%; right: 4%; top: 12%; } .c2 { width: 28%; left: 6%; bottom: 0; } .c3 { width: 24%; left: 38%; bottom: 6%; } .c4 { width: 20%; right: 10%; bottom: 0; }
	.names { list-style: none; margin: 0; padding: 0; text-align: center; display: grid; gap: 6px; font-size: 19px; }

	.cards { position: relative; z-index: 1; display: flex; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; height: 78%; margin-top: 40px; }
	.cards::-webkit-scrollbar { display: none; }
	.card { flex: 0 0 86%; margin: 0 7%; scroll-snap-align: center; border-radius: 6px; padding: 18px; display: flex; flex-direction: column; gap: 14px; background: #191414; overflow: hidden; }
	.card.aur { background: linear-gradient(160deg, #3a5bff 0, #121212 45%), #121212; }
	.card.vio { background: linear-gradient(160deg, #5b2bd9 0, #121212 45%); }
	.card.grn { background: linear-gradient(160deg, #2fb36b 0, #121212 45%); }
	.card h3 { margin: 0; text-align: center; font-size: 17px; color: #f4806b; }
	.hero { width: 58%; align-self: center; }
	.hero.trio { width: 100%; display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
	.avatar { display: grid; place-items: center; aspect-ratio: 1; border-radius: 50%; overflow: hidden; background: #2fb36b; font-size: 64px; font-weight: 800; }
	.avatar img { width: 100%; height: 100%; object-fit: cover; }
	.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 10px; font-size: 12px; }
	.grid .wide { grid-column: 1 / -1; }
	.grid small { display: block; opacity: 0.65; margin-bottom: 3px; }
	.grid p { margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 700; }
	.grid b { font-size: 18px; color: #cdf564; display: block; }
	.dots { position: relative; z-index: 1; display: flex; gap: 6px; justify-content: center; margin-top: 10px; }
	.dots i { width: 6px; height: 6px; border-radius: 50%; background: rgb(255 255 255 / 0.35); }
	.dots i.on { background: #fff; }

	footer { position: absolute; z-index: 3; inset: auto 0 0; height: calc(env(safe-area-inset-bottom) + 86px); pointer-events: none; }
	footer > * { pointer-events: auto; }
	.next { position: absolute; left: 14px; bottom: calc(env(safe-area-inset-bottom) + 18px); display: grid; justify-items: center; gap: 4px; color: #fff; }
	.next small { font-size: 10px; font-weight: 700; }
	.next :global(svg) { width: 36px; height: 36px; padding: 9px; border-radius: 50%; background: rgb(0 0 0 / 0.45); }
	footer .pillbtn { position: absolute; left: 50%; transform: translateX(-50%); bottom: calc(env(safe-area-inset-bottom) + 22px); white-space: nowrap; }
	.top20 { position: absolute; right: 16px; bottom: calc(env(safe-area-inset-bottom) + 22px); width: 44px; height: 44px; border-radius: 50%; background: rgb(0 0 0 / 0.5); color: #fff; font-size: 10px; font-weight: 900; line-height: 1.1; }
	.bar { position: absolute; left: 14px; right: 14px; bottom: calc(env(safe-area-inset-bottom) + 6px); height: 3px; border-radius: 2px; background: rgb(255 255 255 / 0.25); }
	.bar::after { content: ''; position: absolute; inset: 0; transform-origin: left; transform: scaleX(var(--p)); background: #fff; border-radius: 2px; }
	@media (prefers-reduced-motion: reduce) { .arcs::before, .arcs::after, .aurora, .glow, .floaters span, .hint .dot, .story.on * { animation: none !important; } }
</style>
