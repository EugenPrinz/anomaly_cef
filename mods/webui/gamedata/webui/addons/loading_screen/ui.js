// [ext:webui] loading_screen: small helpers the themes share.

// a tip card in a holder: the new one slides in, the old one slides out and goes
export function swapCard(holder, fill, cls = 'card') {
	const old = [...holder.children].filter((c) => !c.classList.contains('leave'));
	const card = document.createElement('div');
	card.className = `${cls} enter`;
	fill(card);
	holder.appendChild(card);
	void card.offsetWidth;            // the start position is in before the transition
	card.classList.remove('enter');
	for (const o of old) {
		o.classList.add('leave');
		setTimeout(() => o.remove(), 650);
	}
	return card;
}

export function el(tag, cls, text) {
	const e = document.createElement(tag);
	if (cls) e.className = cls;
	if (text != null) e.textContent = text;
	return e;
}

// "12.4" seconds since the start of the load, padded like a kernel log
export function stamp(ms, width = 8) {
	return (ms / 1000).toFixed(3).padStart(width, ' ');
}

// the dust motes: each its own compositor animation (CSS .mote in the theme)
export function dust(holder, n, { minS = 2, maxS = 7 } = {}) {
	for (let i = 0; i < n; i++) {
		const d = el('div', 'mote');
		const size = minS + Math.random() * (maxS - minS);
		d.style.cssText = `left:${(Math.random() * 100).toFixed(1)}%;top:${(20 + Math.random() * 80).toFixed(1)}%;` +
			`width:${size.toFixed(1)}px;height:${size.toFixed(1)}px;--d:${(9 + Math.random() * 12).toFixed(1)}s;` +
			`--delay:${(-Math.random() * 20).toFixed(1)}s;--o:${(0.15 + Math.random() * 0.45).toFixed(2)};` +
			`--dx:${(-60 + Math.random() * 120).toFixed(0)}px;--dy:${(-120 - Math.random() * 220).toFixed(0)}px`;
		holder.appendChild(d);
	}
}
