// The radio and the music player (ui_pda_radio_tab, configs\ui\pda_radio_16.xml): the buttons call the actions of the
// native tab through Lua (pda.radio {act}); what plays comes back (pda.data radio) and every second while the tab is seen.
import kit, { h, effect } from '/kit/js/kit.js';
import { at, frame9, btn, pic, UX, U, T, same } from './skin.js';
import { tabData } from './tabs.js';

const frame = (x, y, w, hh) => at(x, y, w, hh, { class: 'pda-frame' }, frame9('ui_inGame2_pda_buttons_background'));
const B = 'ui_inGame2_pda_Filtr_radio_plyr_btn_';

export function radioTab(pda) {
	const { data } = tabData(pda, 'radio', 'eptRadio', 1000);
	const root = h('div', { 'data-tut': 'pda.radio' });
	root.append(frame(28, 41, 764, 90), frame(28, 137, 764, 347), frame(28, 490, 764, 218),
		at(35, 150, 754, 30, { class: 'pda-text pda-caption-c' }, T('pda_btn_radio_title')),
		at(35, 503, 754, 30, { class: 'pda-text pda-caption-c' }, T('pda_btn_plyr_title')),
		pic('ui_inGame2_pda_Filtr_plyer_interface_off', { class: 'pda-at', style: `left:${UX(204)};top:${U(561)};width:${UX(410)};height:${U(76)}` }));
	// the scale of the radio: off, or the marker of channel 1 / 2
	const scale = pic('ui_inGame2_pda_Filtr_radio_plyr_interface_off', { class: 'pda-at', style: `left:${UX(204)};top:${U(294)};width:${UX(410)};height:${U(120)}` });
	root.append(scale);
	const act = (a) => () => { pda.send('pda.radio', { act: a }); kit.tooltip.hide(); };
	const button = (id, x, y, w, hh, a) => btn(id, { class: 'pda-at pda-radio-btn', style: `left:${UX(x)};top:${U(y)};width:${UX(w)};height:${U(hh)}`, 'data-act': a, onclick: act(a) });
	root.append(
		button(B + 'channel_1', 204, 206, 200, 78, 'ch1'), button(B + 'channel_2', 413, 206, 200, 78, 'ch2'),
		button(B + 'v_down', 300, 428, 48, 30, 'r_down'), button(B + 'v_up', 350, 428, 48, 30, 'r_up'),
		button(B + 'stop', 420, 428, 48, 30, 'r_stop'), button(B + 'start', 470, 428, 48, 30, 'r_start'),
		button(B + 'playlist', 166, 652, 48, 30, 'p_list'), button(B + 'loop', 216, 652, 48, 30, 'p_loop'), button(B + 'shuffle', 267, 652, 48, 30, 'p_shuffle'),
		button(B + 'v_down', 336, 652, 48, 30, 'p_down'), button(B + 'v_up', 387, 652, 48, 30, 'p_up'), button(B + 'prev', 454, 652, 48, 30, 'p_prev'),
		button(B + 'stop2', 504, 652, 48, 30, 'p_stop'), button(B + 'start2', 555, 652, 48, 30, 'p_start'), button(B + 'next', 605, 652, 48, 30, 'p_next'));
	// the texts of the player
	const t = (x, y, w, hh, cls) => at(x, y, w, hh, { class: `pda-text ${cls}` });
	const left = t(381, 563, 56, 20, 'pda-radio-blue c'), shuffle = t(206, 563, 56, 20, 'pda-radio-blue c'), loop = t(555, 563, 56, 20, 'pda-radio-blue c');
	const playlist = t(212, 590, 392, 20, 'pda-radio-gray'), playing = t(212, 605, 392, 25, 'pda-radio-blue big blink');
	root.append(left, shuffle, loop, playlist, playing);
	onDataDraw();
	function onDataDraw() {
		effect(() => {
			const v = data.value;
			if (!v || same(root, v)) return;
			const ch = v.ch | 0;
			scale.style.backgroundImage = `url("/tex-region/ui_inGame2_pda_Filtr_radio_plyr_interface_${ch ? 'ch' + ch : 'off'}.png")`;
			left.textContent = v.time || ''; shuffle.textContent = v.shuffle || ''; loop.textContent = v.loop || '';
			playlist.textContent = v.playlist || ''; playing.textContent = v.playing || '';
		});
	}
	pda.radio = { data };
	return root;
}
