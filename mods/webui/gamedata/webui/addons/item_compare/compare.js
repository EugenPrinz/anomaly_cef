// item_compare: the [extend] script (classic, deferred - the engine puts it into the <head> of the window's page).
// A page built on the kit runs it through window.webuiExtend (kit.game then carries via = item_compare); a page
// without the kit (the core's demo grid) gets the kit's modules imported here, without kit.boot, and a lighter mode
// (no 3D in the window, no kit layers). The code is the ES module js/main.js.
(function () {
	'use strict';
	var ADDON = 'item_compare';
	var MAIN = '/addons/item_compare/js/main.js';
	var started = false;

	function start(kit, page, bare) {
		if (started) return;
		started = true;
		import(MAIN)
			.then(function (m) { m.setup(kit, page, { bare: bare }); })
			.catch(function (e) { console.error('item_compare: ' + (e && e.stack || e)); });
	}

	(window.webuiExtend = window.webuiExtend || []).push({
		addon: ADDON,
		setup: function (kit, page) { start(kit, page, false); },
	});

	// no kit page: window.kit never appears (a kit page sets it when it imports the kit, before boot)
	function bare() {
		if (started || window.kit) return;
		import('/kit/js/kit.js').then(function (m) {
			if (started) return;
			var kit = m.default;
			var g = kit.game.as(ADDON);
			var k = new Proxy(kit, { get: function (t, p) { return p === 'game' ? g : t[p]; } });
			start(k, { id: 'inventory', params: {}, url: location.href, inGame: kit.bridge.inGame, addon: ADDON }, true);
		}).catch(function (e) { console.error('item_compare: ' + (e && e.stack || e)); });
	}
	if (document.readyState === 'complete') setTimeout(bare, 2500);
	else window.addEventListener('load', function () { setTimeout(bare, 2500); });
})();
