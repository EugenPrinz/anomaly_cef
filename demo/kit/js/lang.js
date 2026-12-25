// webui kit: the language of a page. The engine gives the browser the language of the game when it starts
// (navigator.language), so a page knows it at once, before the first message of Lua: 'ru' for a Russian or a Ukrainian
// game, 'en' for any other. In a plain browser - its own language, or ?lang=en / ?lang=ru in the address.
//
//   import { tx, lang } from '../../kit/js/lang.js';        // or kit.tx, kit.lang
//   tx('Закрыть', 'Close')
//
// The names of things (items, levels, factions) come from the string table of the game, not from here.
const asked = new URLSearchParams(location.search).get('lang') || navigator.language || 'en';
export const lang = /^(ru|uk|ukr|be)/i.test(asked) ? 'ru' : 'en';
export const tx = (ru, en) => (lang === 'ru' ? ru : en ?? ru);
