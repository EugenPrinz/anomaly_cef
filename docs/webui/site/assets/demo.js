// The demos of the site: there is no game here, so no textures of it and no lessons - the flat look of the kit.
// (Before the page's own modules: they read the address.)
(() => {
	const q = new URLSearchParams(location.search);
	if (q.get('skin') && q.get('tutorial')) return;
	q.set('skin', 'flat');
	q.set('tutorial', 'off');
	history.replaceState(null, '', `?${q}${location.hash}`);
})();
