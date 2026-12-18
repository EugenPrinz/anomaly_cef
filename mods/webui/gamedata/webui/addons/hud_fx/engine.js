// hud_fx: effects the page cannot draw itself, asked from the engine through the kit's SDK (permissions screen.fx,
// camera.fx in addon.ltx; the player can switch them off in the addons manager). Off by default (the panel: "Через
// движок"): the bench measures webui alone.
//   psy      -> game.screen.fx_set slot 0 { duality, blur } (the engine's parametric post-process); while the engine
//               has none (E_FAILED) -> game.screen.pp_play('psy_antenna', cyclic) + pp_factor
//            -> game.screen.displace('map.html', k): the game image ripples by the map this addon draws (map.js)
//   emission -> displace too (heat shimmer at the top), game.camera.shake on each flash of the glow
// The map page gets { psy, em } over BroadcastChannel('hud_fx'). Errors are expected and quiet (one log line per
// code): E_FAILED (no engine part yet), E_RATE, E_PERMISSION (switched off), E_NOT_FOUND.
import { game } from '/kit/js/game.js';
import bridge from '/kit/js/bridge.js';

const PSY_FILE = 'psy_antenna';      // anims\psy_antenna.ppe of the game
const MAP_PAGE = 'map.html';         // of this addon's folder

export function createEngineFx() {
	let on = false;
	let fxSet = true;                  // the engine has fx_set (until it says E_FAILED)
	let ppOk = true;                   // the file post-process works
	let ppId = null, ppPending = false;
	let psyShown = 0, psyAt = 0;
	let shakeOk = true;
	let dispOk = true, dispOpen = false, dispK = 0, dispAt = 0;
	let chan = null;
	try { chan = new BroadcastChannel('hud_fx'); } catch { /* none */ }
	let mapSent = '';
	const warned = new Set();
	const quiet = (what) => (e) => {
		const code = e && e.code;
		if (!warned.has(`${what}:${code}`)) { warned.add(`${what}:${code}`); console.warn(`hud_fx: ${what}: ${code || e}`); }
		return code;
	};
	const inGame = () => bridge.inGame;

	function clearPsy() {
		if (!inGame()) return;
		if (psyShown > 0 && fxSet) game.screen.fx_clear(0, 400).catch(quiet('fx_clear'));
		if (ppId != null) { game.screen.pp_stop(ppId).catch(quiet('pp_stop')); ppId = null; }
		psyShown = 0;
	}
	function closeMap() {
		if (dispOpen && inGame()) game.screen.displace(null, 0).catch(quiet('displace'));
		dispOpen = false;
		dispK = 0;
	}

	// psy 0..1 (eased), now ms; at most 2 updates a second, only when it changed enough
	function psy(v, now) {
		if (!on || !inGame()) return;
		const want = v > 0.25 ? v : 0;
		if (want === 0) { if (psyShown > 0) clearPsy(); return; }
		if (Math.abs(want - psyShown) < 0.05 || now - psyAt < 500) return;
		psyAt = now;
		psyShown = want;
		if (fxSet) {
			game.screen.fx_set({ duality: { h: 0.02 * want, v: 0.01 * want }, blur: 0.3 * want }, 0, 450)
				.catch((e) => { if (quiet('fx_set')(e) === 'E_FAILED') { fxSet = false; psyShown = 0; } });
			return;
		}
		if (!ppOk) return;
		if (ppId == null) {
			if (ppPending) return;
			ppPending = true;
			game.screen.pp_play(PSY_FILE, true)
				.then((id) => { ppId = id; ppPending = false; if (!on) clearPsy(); else game.screen.pp_factor(id, psyShown).catch(quiet('pp_factor')); })
				.catch((e) => { ppPending = false; const c = quiet('pp_play')(e); if (c !== 'E_RATE') ppOk = false; psyShown = 0; });
		} else game.screen.pp_factor(ppId, want).catch(quiet('pp_factor'));
	}

	// the displacement map: what it shows (to the map page) and how strong (to the engine), at most 2 changes a second
	function distort(psyV, emV, now) {
		if (!on || !inGame()) return;
		const p = psyV > 0.2 ? +psyV.toFixed(2) : 0, e = emV > 0.1 ? +emV.toFixed(2) : 0;
		const sig = `${p}|${e}`;
		if (chan && sig !== mapSent) { mapSent = sig; chan.postMessage({ type: 'map', psy: p, em: e }); }
		if (!dispOk) return;
		const k = Math.max(p, e);
		if (k === 0) { if (dispOpen) closeMap(); return; }
		if (now - dispAt < 500 || (dispOpen && Math.abs(k - dispK) < 0.05)) return;
		dispAt = now;
		const first = !dispOpen;
		dispOpen = true;
		dispK = k;
		game.screen.displace(first ? MAP_PAGE : null, k)
			.catch((err) => { const c = quiet('displace')(err); if (c !== 'E_RATE') { dispOk = false; dispOpen = false; } });
	}

	// a flash of the emission's glow, strength 0..1
	function emFlash(k) {
		if (!on || !shakeOk || !inGame()) return;
		game.camera.shake(Math.min(1, 0.1 + 0.3 * k), 90, 700)
			.catch((e) => { if (quiet('camera.shake')(e) === 'E_FAILED') shakeOk = false; });
	}

	return {
		psy, distort, emFlash,
		set(v) {
			v = !!v;
			if (v === on) return;
			if (!v) { clearPsy(); closeMap(); if (chan) { chan.postMessage({ type: 'map', psy: 0, em: 0 }); mapSent = ''; } }
			on = v;
		},
		get on() { return on; },
	};
}
