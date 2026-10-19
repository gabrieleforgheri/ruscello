<script lang="ts">
	import { menu, closeMenu } from '../lib/menu.svelte.ts'
	import { go } from '../lib/router.svelte.ts'
	import { me } from '../lib/me.svelte.ts'
	import { drag } from '../lib/gestures.ts'
	import { t } from '../lib/i18n.ts'
	import Icon, { type IconName } from './Icon.svelte'
	import Avatar from './Avatar.svelte'
	import { isPrivate, setPrivate } from '../lib/private.svelte.ts'
	import { hasNews } from '../lib/news.svelte.ts'
	import { layout } from '../lib/layout.svelte.ts'

	/* Il menu laterale (SideMenu.swift), dall'iniziale in cima alla Home:
	 * statistiche, scaricati, impostazioni, l'area personale e i crediti.
	 * Sul computer al suo posto c'e' la tendina sotto l'avatar (DesktopTop). */
	let dx = $state(0)
	const ITEMS: [IconName, string, () => void][] = [
		['bell', t('Novità'), () => go({ name: 'news' })],
		['stats', t('Statistiche di ascolto'), () => go({ name: 'stats' })],
		['download', t('Contenuti scaricati'), () => go({ name: 'downloads' })],
		['settings', t('Impostazioni e privacy'), () => go({ name: 'settings' })]
	]
</script>

{#if menu.open && !layout.desktop}
	<div class="layer">
		<button class="veil" onclick={closeMenu} aria-label={t('Chiudi')}></button>
		<nav
			class="panel"
			class:dragging={dx < 0}
			style:transform={dx ? `translateX(${dx}px)` : undefined}
			use:drag={{ axis: 'x', canStart: (d) => d < 0, move: (d) => (dx = Math.min(0, d)), end: (d, v) => ((dx = 0), (d < -80 || v < -0.5) && closeMenu()) }}
		>
			<div class="who">
				<Avatar name={me.name} avatar={me.avatar} size={52} />
				<div><p class="name ellipsis">{me.name}</p><p class="host">music.yrb4g.com</p></div>
			</div>
			{#each ITEMS as [icon, label, action]}
				<button class="item" onclick={action}><Icon name={icon} size={24} weight={1.7} />{label}{#if icon === 'bell' && hasNews()}<i class="newdot"></i>{/if}</button>
			{/each}
			<button class="item" role="switch" aria-checked={isPrivate()} onclick={() => (setPrivate(!isPrivate()), closeMenu())}><Icon name="lock" size={24} weight={1.7} />{t('Sessione privata')}{#if isPrivate()}<span class="on"><Icon name="check" size={18} weight={2.4} /></span>{/if}</button>
			
			<a class="item" href="https://yrb4g.com/account/musica" target="_blank" rel="noopener"><Icon name="key" size={24} weight={1.7} />{t('Password per le app')}</a>
			<a class="item" href="https://yrb4g.com/account" target="_blank" rel="noopener"><Icon name="external" size={24} weight={1.7} />{t('Il tuo account yG')}</a>
			<a class="credit" href="https://github.com/fredric27/navify" target="_blank" rel="noopener">{t('Powered by Navify')} · GitHub</a>
		</nav>
	</div>
{/if}

<style>
	.newdot { margin-left: auto; width: 8px; height: 8px; border-radius: 50%; background: #1e5bff; }
	.on { margin-left: auto; color: var(--accent); display: grid; }
	.layer { position: fixed; inset: 0; z-index: 90; }
	.veil { position: absolute; inset: 0; background: rgb(0 0 0 / 0.6); animation: fade 0.25s; }
	.panel { position: absolute; top: 0; bottom: 0; left: 0; width: min(85vw, 340px); background: var(--sheet); padding: calc(var(--safe-top) + 20px) 0 calc(var(--safe-bottom) + 20px); display: flex; flex-direction: column; animation: slide 0.3s var(--ease); transition: transform 0.25s var(--ease); touch-action: pan-y; }
	.panel.dragging { transition: none; }
	@keyframes slide { from { transform: translateX(-100%); } }
	@keyframes fade { from { opacity: 0; } }
	.who { display: flex; align-items: center; gap: 12px; padding: 0 20px 20px; border-bottom: 1px solid var(--divider); margin-bottom: 8px; }
	.name { font-size: 20px; font-weight: 700; }
	.host { font-size: 13px; color: var(--text-2); }
	.item { display: flex; align-items: center; gap: 16px; padding: 14px 20px; font-size: 16px; text-align: left; text-decoration: none; }
	.item :global(svg) { color: var(--text-2); }
	.item:active { background: rgb(255 255 255 / 0.06); }
	.credit { margin-top: auto; padding: 16px 20px 0; font-size: 12px; color: var(--text-2); text-decoration: none; }
</style>
