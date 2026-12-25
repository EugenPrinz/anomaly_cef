// The browser of the addon: YouTube, the search of Google and a video by its link. The page itself reaches no site: a
// whole site opens in a browser of its own that the engine draws over the empty place of the page (game.net.site_*), a
// video by a link - in a frame with the player only (embed: the page is of this addon, its policy lets the frame in) or
// as a page of the site. Nothing of it starts before the player allows the network.
// Used by the window (youtube.js) and by the tab of the PDA (pda_tab.js).
import { tx } from '/kit/js/lang.js';
import { videoId, frameUrl } from './video_id.js';

// -> { root, stop(), show(on) }: show(false) - the place is not seen now (the site pauses and is silent)
export function createBrowser(kit, { embed = false, onClose = null } = {}) {
	const { ui, h, signal, computed, effect, game } = kit;
	const NAME = { youtube: 'YouTube', google: 'Google' };
	const text = signal('');
	const note = signal('');
	const busy = signal(false);
	const video = signal(null);	// the id of the video in the player
	const site = signal(null);	// 'youtube' | 'google': the site opened last
	const state = signal({});	// what the engine says of it: url, title, loading, back, forward

	const screen = h('div', { class: 'yt-screen' });
	const rect = () => {
		const r = screen.getBoundingClientRect();
		return [r.left, r.top, r.width, r.height].map(Math.round);
	};
	const failed = (e) => {
		note.value = e.code === 'E_PERMISSION' ? tx('Доступ к интернету не разрешён', 'Internet access was not allowed') : tx(`Не получилось: ${e.message}`, `Did not work: ${e.message}`);
	};

	// asks the player once for all of it, then does it
	async function online(what) {
		if (busy.peek()) return;
		busy.value = true;
		note.value = tx('Ждём разрешения…', 'Waiting for your permission…');
		try {
			await game.net.request();
			note.value = '';
			await what();
		} catch (e) { failed(e); } finally { busy.value = false; }
	}

	const openSite = (kind, query = '') => online(async () => {
		video.value = null;
		state.value = { loading: true };
		site.value = kind;
		try { await game.net.site_open(kind, query, ...rect()); } catch (e) { site.value = null; throw e; }
	});
	const go = (what) => game.net.site_go(what).catch(failed);

	function stop() {
		video.value = null;
		if (site.peek()) game.net.site_close().catch(() => {});
		site.value = null;
		state.value = {};
	}

	// the field: a link to a video - the player; other words - a search on the site that is open (YouTube at first)
	function enter() {
		const t = text.peek().trim();
		if (!t) return openSite(site.peek() || 'youtube');
		const id = /[/.]/.test(t) ? videoId(t) : null;
		if (id && !embed) return openSite('youtube', `v=${id}`);
		if (id) return online(async () => { stop(); video.value = id; });
		if (/^https?:/i.test(t)) { note.value = tx('Открыть можно только видео с YouTube, другие адреса закрыты', 'Only YouTube videos can be opened, other addresses are blocked'); return undefined; }
		return openSite(site.peek() || 'youtube', t);
	}

	const hostOf = (url) => { try { return new URL(url).hostname; } catch { return ''; } };
	kit.bridge.on('webui.site', (m) => {
		if (m.blocked) {
			const host = hostOf(m.blocked);
			note.value = host === 'accounts.google.com' ? tx('Вход в аккаунт в игре закрыт', 'Signing in to an account is blocked in the game') : tx(`Ссылка ведёт на другой сайт (${host || 'не https'}), в игре он закрыт`, `The link leads to another site (${host || 'not https'}), it is blocked in the game`);
		} else if (m.closed) {
			site.value = null;
			state.value = {};
			note.value = { permission: tx('Доступ к интернету выключен', 'Internet access is off'), crash: tx('Страница сайта упала, откройте её снова', 'The page of the site crashed, open it again') }[m.closed] || '';
		} else if (m.error) {
			note.value = tx('Сайт не открылся: проверьте интернет', 'The site did not open: check your internet connection');
		} else {
			if (m.url && m.url !== state.peek().url) note.value = '';
			state.value = m;
		}
	});
	new ResizeObserver(() => { if (site.peek()) game.net.site_rect(...rect()).catch(() => {}); }).observe(screen);

	effect(() => {
		const id = video.value;
		screen.replaceChildren(id
			? h('iframe', { src: frameUrl(id), allow: 'autoplay; encrypted-media', referrerpolicy: 'strict-origin-when-cross-origin', title: 'YouTube' })
			: h('div', { class: 'yt-empty', text: site.value ? tx('Загружается…', 'Loading…') : tx('Откройте YouTube или Google, либо вставьте ссылку на видео', 'Open YouTube or Google, or paste a link to a video') }));
	});

	const siteButton = (kind) => ui.button({ label: NAME[kind], disabled: busy, active: computed(() => site.value === kind), onClick: () => openSite(kind) });
	const navButton = (label, title, what, off) => ui.button({ label, title, disabled: computed(() => !site.value || off()), onClick: () => go(what) });

	const root = h('div', { class: 'yt-browser' },
		h('div', { class: 'yt-bar' },
			siteButton('youtube'), siteButton('google'),
			navButton('←', tx('Назад', 'Back'), 'back', () => !state.value.back),
			navButton('→', tx('Вперёд', 'Forward'), 'forward', () => !state.value.forward),
			navButton('⟳', tx('Обновить', 'Refresh'), 'reload', () => false),
			h('div', { class: 'yt-field' }, ui.input({ value: text, placeholder: tx('Поиск или ссылка на видео', 'Search or a link to a video'), maxLength: 200, onEnter: enter })),
			ui.button({ label: tx('Найти', 'Search'), disabled: busy, onClick: enter }),
			ui.button({ label: tx('Стоп', 'Stop'), disabled: computed(() => !video.value && !site.value), onClick: stop }),
			onClose && ui.button({ label: tx('Закрыть', 'Close'), onClick: () => { stop(); onClose(); } })),
		screen,
		h('div', { class: 'yt-note' },
			h('span', { class: 'yt-title', text: computed(() => (state.value.title ? `${hostOf(state.value.url)} — ${state.value.title}` : '')) }),
			h('span', { class: 'yt-warn', text: note })));
	return { root, stop, show: (on) => { if (site.peek()) game.net.site_show(!!on).catch(() => {}); } };
}
