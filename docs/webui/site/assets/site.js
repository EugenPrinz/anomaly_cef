// The site of webui: the menu on a phone, copy buttons, the search (an index made at the build, no server), the filter of
// the SDK reference, the mark of the section in the contents, and the pages of the game that run here in a frame.
'use strict';
(() => {
	const $ = (s, r = document) => r.querySelector(s);
	const $$ = (s, r = document) => [...r.querySelectorAll(s)];
	const T = JSON.parse(document.body.dataset.t || '{}');
	const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

	// ---------------------------------------------------------------------------------------------------- the menu
	const side = $('#side'), burger = $('.burger');
	const menu = (on) => { side.classList.toggle('open', on); burger.setAttribute('aria-expanded', on); document.documentElement.style.overflow = on ? 'hidden' : ''; };
	if (side && burger) {
		burger.addEventListener('click', () => menu(!side.classList.contains('open')));
		addEventListener('keydown', (e) => { if (e.key === 'Escape' && side.classList.contains('open')) { menu(false); burger.focus(); } });
		matchMedia('(min-width: 901px)').addEventListener('change', (m) => m.matches && menu(false));
		const cur = $('[aria-current]', side);
		if (cur && cur.offsetTop > side.clientHeight - 80) side.scrollTop = cur.offsetTop - side.clientHeight / 2;
	}
	const toc = $('.toc details');
	if (toc && matchMedia('(max-width: 1240px)').matches) toc.open = false;
	for (const l of $$('.langs a')) l.addEventListener('click', () => { l.hash = location.hash; }); // the same section in the other language

	// --------------------------------------------------------------------------------------------- the theme, the tabs
	$('.theme')?.addEventListener('click', () => {
		const dark = document.documentElement.classList.toggle('dark');
		try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch { /* a private window: until the page is closed */ }
	});
	for (const list of $$('.tablist')) {
		const tabs = $$('[role=tab]', list);
		const pick = (t) => { for (const x of tabs) { const on = x === t; x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1; $(`#${x.getAttribute('aria-controls')}`).hidden = !on; } };
		tabs.forEach((t, i) => {
			t.tabIndex = i ? -1 : 0;
			t.addEventListener('click', () => pick(t));
			t.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; pick(n); n.focus(); } });
		});
	}

	// ------------------------------------------------------------------------------------------------ copy buttons
	for (const f of $$('.code')) {
		const b = el('button', { type: 'button', className: 'copy', textContent: T.copy });
		b.addEventListener('click', async () => {
			const text = $('code', f).textContent;
			try { await navigator.clipboard.writeText(text); } catch {
				const r = document.createRange(); r.selectNodeContents($('code', f));
				getSelection().removeAllRanges(); getSelection().addRange(r); document.execCommand('copy');
			}
			b.textContent = T.copied;
			setTimeout(() => { b.textContent = T.copy; }, 1500);
		});
		f.append(b);
	}

	// ------------------------------------------------------------------------------------- where we are in the page
	const links = new Map($$('.toc a').map((a) => [decodeURIComponent(a.hash.slice(1)), a]));
	const heads = [...links.keys()].map((id) => document.getElementById(id)).filter(Boolean);
	if (heads.length) {
		let busy = false;
		const mark = () => {
			busy = false;
			let now = heads[0];
			for (const h of heads) { if (h.getBoundingClientRect().top < 140) now = h; else break; }
			for (const [id, a] of links) a.classList.toggle('here', id === now.id);
		};
		addEventListener('scroll', () => { if (!busy) { busy = true; requestAnimationFrame(mark); } }, { passive: true });
		mark();
	}

	// ---------------------------------------------------------------------------------- the filter of the SDK reference
	const filter = $('#fn-filter');
	if (filter) {
		const fns = $$('.fn'), count = $('#fn-count'), all = count.textContent;
		const run = () => {
			const words = filter.value.toLowerCase().split(/\s+/).filter(Boolean);
			let n = 0;
			for (const f of fns) { const ok = words.every((w) => f.dataset.k.includes(w)); f.hidden = !ok; n += ok; }
			for (const h of $$('h2[id^="ns-"]')) {
				let x = h.nextElementSibling, any = false;
				while (x && x.classList.contains('fn')) { any ||= !x.hidden; x = x.nextElementSibling; }
				h.hidden = !any;
			}
			count.textContent = words.length ? `${T.shown}: ${n}` : all;
		};
		filter.addEventListener('input', run);
		addEventListener('hashchange', () => { if (filter.value && $(`[id="${CSS.escape(location.hash.slice(1))}"][hidden]`)) { filter.value = ''; run(); } });
	}

	// ------------------------------------------------------------------------------------------------------ the search
	const dlg = $('dialog.search');
	if (dlg) {
		const input = $('input', dlg), list = $('#hits'), root = document.body.dataset.root || './';
		let index = null, loading = null, sel = 0;
		const load = () => (loading ||= fetch(document.body.dataset.search).then((r) => r.json()).then((d) => {
			index = d.map(([url, page, head, text]) => ({ url, page, head, text, p: norm(page), h: norm(head), x: norm(text) }));
		}).catch(() => { loading = null; }));
		const norm = (s) => s.toLowerCase().replace(/ё/g, 'е').replace(/ʼ|’/g, "'");
		// a long word also matches without its ending (Russian and Ukrainian cases)
		const stem = (w) => (w.length > 5 && /[а-яіїєґ]$/.test(w) ? w.slice(0, -2) : w);
		const find = (q) => {
			const words = norm(q).split(/[\s,;]+/).filter(Boolean).map(stem);
			if (!words.length) return [];
			const phrase = norm(q).trim(), res = [];
			for (const r of index) {
				let s = 0;
				for (const w of words) {
					const at = r.h.indexOf(w), pt = r.p.indexOf(w), xt = r.x.indexOf(w);
					if (at < 0 && pt < 0 && xt < 0) { s = -1; break; }
					s += (at >= 0 ? 12 + (at === 0 || /[\s.(_]/.test(r.h[at - 1]) ? 6 : 0) : 0) + (pt >= 0 ? 5 : 0) + (xt >= 0 ? 2 : 0);
				}
				if (s < 0) continue;
				if (r.h === phrase || r.h.startsWith(phrase + '(') || r.h.includes('.' + phrase + '(')) s += 30;
				if (r.x.includes(phrase)) s += 3;
				if (!r.head) s += 3;
				res.push([s, r]);
			}
			return res.sort((a, b) => b[0] - a[0]).slice(0, 24).map((x) => x[1]);
		};
		const marked = (text, words) => {
			const n = norm(text), out = document.createDocumentFragment();
			let i = 0;
			while (i < text.length) {
				let at = -1, len = 0;
				for (const w of words) { const k = n.indexOf(w, i); if (k >= 0 && (at < 0 || k < at)) { at = k; len = w.length; } }
				if (at < 0) break;
				out.append(text.slice(i, at), el('mark', { textContent: text.slice(at, at + len) }));
				i = at + len;
			}
			out.append(text.slice(i));
			return out;
		};
		const pick = (i) => {
			const items = $$('li[role=option]', list);
			if (!items.length) return;
			sel = (i + items.length) % items.length;
			items.forEach((x, k) => x.setAttribute('aria-selected', k === sel));
			items[sel].scrollIntoView({ block: 'nearest' });
			input.setAttribute('aria-activedescendant', items[sel].id);
		};
		const show = async () => {
			const q = input.value;
			if (!index) { list.replaceChildren(el('li', { textContent: T.loading, style: 'padding:9px 12px' })); await load(); if (q !== input.value) return; }
			if (!q.trim()) { list.replaceChildren(); input.setAttribute('aria-expanded', 'false'); return; }
			const hits = index ? find(q) : [], words = norm(q).split(/[\s,;]+/).filter(Boolean).map(stem);
			input.setAttribute('aria-expanded', String(hits.length > 0));
			if (!hits.length) { list.replaceChildren(el('li', { textContent: T.nothing, style: 'padding:9px 12px' })); return; }
			list.replaceChildren(...hits.map((r, i) => {
				const at = Math.max(0, Math.min(...words.map((w) => { const k = r.x.indexOf(w); return k < 0 ? 1e9 : k; })));
				const from = at === 1e9 || at < 50 ? 0 : r.text.lastIndexOf(' ', at - 40) + 1;
				const cut = (from ? '… ' : '') + r.text.slice(from, from + 150) + (r.text.length > from + 150 ? ' …' : '');
				const li = el('li', { id: `hit-${i}` }, el('a', { href: root + r.url, tabIndex: -1 },
					el('b', {}, marked(r.head || r.page, words)), el('small', {}, r.head ? `${r.page}. ` : '', marked(cut, words))));
				li.setAttribute('role', 'option');
				li.addEventListener('pointermove', () => sel !== i && pick(i));
				li.addEventListener('click', () => dlg.close());
				return li;
			}));
			pick(0);
		};
		const open = () => { if (!dlg.open) { dlg.showModal(); load(); input.select(); } };
		$('.search-open').addEventListener('click', open);
		$('.search-close').addEventListener('click', () => dlg.close());
		dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
		input.addEventListener('input', show);
		input.addEventListener('keydown', (e) => {
			if (e.key === 'ArrowDown') { e.preventDefault(); pick(sel + 1); } else if (e.key === 'ArrowUp') { e.preventDefault(); pick(sel - 1); } else if (e.key === 'Enter') { e.preventDefault(); $(`#hit-${sel} a`)?.click(); }
		});
		addEventListener('keydown', (e) => {
			const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
			if ((e.code === 'Slash' && !typing && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) || (e.code === 'KeyK' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); open(); }
		});
	}

	// --------------------------------------------------------------- a page of the game in a frame, started by a click
	for (const d of $$('.demo')) {
		const screen = $('.demo-screen', d), css = getComputedStyle(d);
		const W = +css.getPropertyValue('--w'), H = +css.getPropertyValue('--h');
		$('.demo-run', d).addEventListener('click', () => {
			const small = screen.clientWidth < 560; // on a phone the page gets its real width: a bigger, taller screen
			const w = small ? screen.clientWidth : W;
			if (small) screen.style.aspectRatio = `${w} / ${Math.max(H, 520)}`;
			const f = el('iframe', { src: d.dataset.src, title: 'webui', allow: '' });
			const fit = () => {
				const k = small ? 1 : screen.clientWidth / w;
				f.style.width = `${small ? screen.clientWidth : w}px`;
				f.style.height = `${screen.clientHeight / k}px`;
				f.style.transform = k === 1 ? '' : `scale(${k})`;
			};
			screen.replaceChildren(f);
			fit();
			new ResizeObserver(fit).observe(screen);
			f.addEventListener('load', () => f.focus());
		});
	}
})();
