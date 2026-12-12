<script lang="ts">
	import { onMount } from 'svelte'
	import { t, tn } from '../lib/i18n.ts'
	import Icon from '../components/Icon.svelte'

	/* Jam for a guest without an account, like Spotify's free guests: in person, the music plays
	 * from the host; add songs, and play/pause/skip when the host allows it. */
	type Song = { id: string; title: string; artist?: string; cover?: string; duration?: number }
	type Entry = { song: Song; by?: string }
	type Person = { id: string; name: string; avatar: string | null; mode: string; guest: boolean }
	type View = { host: { name: string; avatar: string | null }; allow: boolean; people: Person[]; current?: Entry; position: number; playing: boolean; at: number; queue: Entry[] }

	const id = location.pathname.split('/').pop() ?? ''
	const api = `/app/jam-ospiti/${encodeURIComponent(id)}`
	const STORE = `yg-music:jam-ospite:${id}`
	let key = $state(sessionStorage.getItem(STORE) ?? '')
	let host = $state<{ name: string; avatar: string | null }>()
	let gone = $state(false)
	let name = $state('')
	let view = $state<View>()
	let query = $state('')
	let results = $state<Song[]>([])
	let note = $state('')
	let now = $state(Date.now())
	let es: EventSource | undefined

	const who = (pid?: string) => view?.people.find((p) => p.id === pid)
	const say = (m: string) => ((note = m), setTimeout(() => note === m && (note = ''), 2500))
	const call = (path: string, body?: unknown) => fetch(`${api}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-jam-ospite': key }, body: JSON.stringify(body ?? {}) })

	function listen() {
		es = new EventSource(`${api}/eventi?chiave=${encodeURIComponent(key)}`)
		es.addEventListener('state', (e) => (view = JSON.parse((e as MessageEvent).data) as View))
		es.addEventListener('end', () => finish())
		es.onerror = () => es?.readyState === EventSource.CLOSED && finish()
	}
	function finish() {
		es?.close()
		sessionStorage.removeItem(STORE)
		key = ''
		view = undefined
		gone = true
	}

	async function join() {
		const r = await fetch(`${api}/entra`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) })
		if (!r.ok) return say(r.status === 409 ? t('La Jam è al completo') : t('Questa Jam è finita'))
		key = ((await r.json()) as { key: string }).key
		sessionStorage.setItem(STORE, key)
		listen()
	}

	let timer: ReturnType<typeof setTimeout>
	function search() {
		clearTimeout(timer)
		timer = setTimeout(async () => {
			if (!query.trim()) return void (results = [])
			const r = await fetch(`${api}/cerca?q=${encodeURIComponent(query)}`, { headers: { 'x-jam-ospite': key } })
			if (r.status === 429) return say(t('Troppe ricerche: aspetta un attimo'))
			if (r.ok) results = ((await r.json()) as { songs: Song[] }).songs
		}, 400)
	}
	async function add(s: Song) {
		const r = await call('/aggiungi', { ids: [s.id] })
		if (r.status === 429) return say(t('Troppe ricerche: aspetta un attimo'))
		say(r.ok ? t('Aggiunto alla Jam') : t('Non è stato possibile aggiungere il brano'))
	}
	async function command(name: string) {
		const r = await call('/comando', { name })
		if (r.status === 403) say(t('Chi ospita ha permesso solo di aggiungere brani'))
	}
	async function leave() {
		await call('/esci').catch(() => {})
		finish()
	}

	const time = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
	const position = $derived(view ? Math.min(view.current?.song.duration ?? 0, view.position + (view.playing ? (now - view.at) / 1000 : 0)) : 0)

	onMount(() => {
		fetch(api).then(async (r) => (r.ok ? (host = ((await r.json()) as { host: typeof host }).host) : (gone = true)))
		if (key) listen()
		const tick = setInterval(() => (now = Date.now()), 500)
		return () => (clearInterval(tick), es?.close())
	})
</script>

{#snippet face(p: { name: string; avatar: string | null }, size = 28)}
	{#if p.avatar}<img class="face" src={p.avatar} alt="" style:width="{size}px" style:height="{size}px" />{:else}<i class="face" style:width="{size}px" style:height="{size}px">{p.name.slice(0, 1).toUpperCase()}</i>{/if}
{/snippet}

<main>
	{#if gone}
		<section class="center">
			<Icon name="jam" size={40} weight={1.6} />
			<h1>{t('Questa Jam è finita')}</h1>
			<p>{t('Chiedi un link nuovo a chi la ospita.')}</p>
		</section>
	{:else if !view}
		<section class="center">
			{#if host}{@render face(host, 88)}{/if}
			<p class="kicker"><Icon name="jam" size={16} weight={1.8} />Jam</p>
			<h1>{host ? t('Unisciti alla Jam di {0}', host.name) : 'Jam'}</h1>
			<p>{t('Di persona: la musica suona da chi ospita. Tu puoi aggiungere brani alla coda.')}</p>
			<form onsubmit={(e) => (e.preventDefault(), name.trim() && join())}>
				<input bind:value={name} maxlength="40" placeholder={t('Il tuo nome')} aria-label={t('Il tuo nome')} autocomplete="nickname" />
				<button class="go" disabled={!name.trim()}>{t('Unisciti')}</button>
			</form>
		</section>
	{:else}
		<header>
			<div>
				<p class="kicker"><Icon name="jam" size={14} weight={1.8} />Jam</p>
				<h2>{t('Jam di {0}', view.host.name)}</h2>
				<p class="dim">{tn(view.people.length, '1 persona', '{0} persone')}</p>
			</div>
			<div class="faces">{#each view.people.slice(0, 6) as p (p.id)}{@render face(p)}{/each}</div>
		</header>

		{#if view.current}
			<section class="now">
				{#if view.current.song.cover}<img class="art" src={view.current.song.cover} alt="" />{:else}<div class="art"></div>{/if}
				<div class="info">
					<b class="ellipsis">{view.current.song.title}</b>
					<span class="ellipsis dim">{view.current.song.artist}</span>
					{#if who(view.current.by)}<span class="dim small">{t('Aggiunto da {0}', who(view.current.by)!.name)}</span>{/if}
				</div>
				<div class="bar"><span style:width="{view.current.song.duration ? (position / view.current.song.duration) * 100 : 0}%"></span></div>
				<div class="times dim small"><span>{time(position)}</span><span>{time(view.current.song.duration ?? 0)}</span></div>
				<div class="controls" class:off={!view.allow}>
					<button onclick={() => command('previous')} aria-label={t('Precedente')}><Icon name="previous" size={24} /></button>
					<button class="play" onclick={() => command(view!.playing ? 'pause' : 'play')} aria-label={view.playing ? t('Pausa') : t('Riproduci')}><Icon name={view.playing ? 'pause' : 'play'} size={26} /></button>
					<button onclick={() => command('next')} aria-label={t('Successivo')}><Icon name="next" size={24} /></button>
				</div>
				{#if !view.allow}<p class="dim small">{t('Chi ospita ha permesso solo di aggiungere brani')}</p>{/if}
			</section>
		{:else}
			<p class="dim pad">{t('Ancora niente in riproduzione: aggiungi un brano.')}</p>
		{/if}

		<section class="pad">
			<input class="search" type="search" bind:value={query} oninput={search} placeholder={t('Cerca brani da aggiungere')} aria-label={t('Cerca brani da aggiungere')} />
			{#each results as s (s.id)}
				<div class="row">
					{#if s.cover}<img class="thumb" src={s.cover} alt="" />{:else}<div class="thumb"></div>{/if}
					<span class="txt"><b class="ellipsis">{s.title}</b><small class="ellipsis dim">{s.artist}</small></span>
					<button class="add" onclick={() => add(s)} aria-label={t('Aggiungi alla Jam')}><Icon name="plus" size={18} weight={2} /></button>
				</div>
			{/each}
		</section>

		<section class="pad">
			<h3>{t('In coda|jam')}</h3>
			{#each view.queue as e, i (i)}
				<div class="row">
					{#if e.song.cover}<img class="thumb" src={e.song.cover} alt="" />{:else}<div class="thumb"></div>{/if}
					<span class="txt"><b class="ellipsis">{e.song.title}</b><small class="ellipsis dim">{e.song.artist}</small></span>
					{#if who(e.by)}<span title={t('Aggiunto da {0}', who(e.by)!.name)}>{@render face(who(e.by)!, 22)}</span>{/if}
				</div>
			{:else}
				<p class="dim small">{t('La coda è vuota')}</p>
			{/each}
		</section>

		<button class="leave" onclick={leave}>{t('Esci dalla Jam')}</button>
	{/if}
	{#if note}<p class="toast">{note}</p>{/if}
</main>

<style>
	main { max-width: 520px; margin: 0 auto; padding: calc(env(safe-area-inset-top) + 16px) 0 40px; color: #fff; }
	.center { min-height: 85vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 24px; text-align: center; }
	.kicker { display: flex; align-items: center; gap: 6px; color: var(--accent, #1ed760); font-weight: 700; margin: 0; font-size: 13px; }
	h1 { margin: 0; font-size: 26px; }
	h2 { margin: 2px 0 0; font-size: 22px; }
	h3 { font-size: 18px; margin: 8px 0 10px; }
	p { margin: 0; }
	.dim { color: var(--text-2, #b3b3b3); }
	.small { font-size: 12px; }
	.pad { padding: 0 16px; margin-top: 20px; }
	form { display: flex; flex-direction: column; gap: 12px; width: 100%; max-width: 320px; margin-top: 8px; }
	input { width: 100%; padding: 12px 14px; border-radius: 8px; border: 0; background: rgb(255 255 255 / 0.1); color: #fff; font: inherit; }
	.go { padding: 12px; border-radius: 999px; background: var(--accent, #1ed760); color: #000; font-weight: 800; }
	.go:disabled { opacity: 0.5; }
	header { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; padding: 0 16px; }
	.faces { display: flex; }
	.faces > :global(* + *) { margin-left: -8px; }
	.face { border-radius: 50%; object-fit: cover; display: inline-grid; place-items: center; background: #535353; font-style: normal; font-weight: 700; font-size: 12px; box-shadow: 0 0 0 2px #121212; vertical-align: middle; }
	.now { margin: 16px; padding: 16px; border-radius: 12px; background: linear-gradient(160deg, rgb(30 215 96 / 0.3), rgb(255 255 255 / 0.05) 70%); display: grid; gap: 10px; }
	.now .art { width: 100%; aspect-ratio: 1; border-radius: 8px; object-fit: cover; background: #282828; }
	.info { display: flex; flex-direction: column; min-width: 0; }
	.info b { font-size: 20px; }
	.bar { height: 4px; border-radius: 2px; background: rgb(255 255 255 / 0.25); overflow: hidden; }
	.bar span { display: block; height: 100%; background: #fff; }
	.times { display: flex; justify-content: space-between; }
	.controls { display: flex; justify-content: center; align-items: center; gap: 28px; }
	.controls.off { opacity: 0.4; }
	.controls button { color: #fff; }
	.controls .play { width: 56px; height: 56px; border-radius: 50%; background: #fff; color: #000; display: grid; place-items: center; }
	.search { margin-bottom: 8px; }
	.row { display: flex; align-items: center; gap: 12px; padding: 6px 0; }
	.thumb { width: 44px; height: 44px; border-radius: 4px; object-fit: cover; background: #282828; flex: none; }
	.txt { flex: 1; min-width: 0; display: flex; flex-direction: column; }
	.add { width: 36px; height: 36px; border-radius: 50%; border: 1px solid rgb(255 255 255 / 0.5); display: grid; place-items: center; color: #fff; }
	.leave { display: block; margin: 28px auto 0; padding: 12px 28px; border-radius: 999px; border: 1px solid rgb(255 255 255 / 0.4); color: #fff; font-weight: 700; }
	.toast { position: fixed; left: 50%; bottom: calc(env(safe-area-inset-bottom) + 24px); transform: translateX(-50%); padding: 10px 16px; border-radius: 8px; background: #fff; color: #000; font-weight: 600; font-size: 14px; }
	.ellipsis { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
</style>
