// webui kit: KeyboardEvent.code in the game. CEF without a window of its own leaves it empty for the keys the engine
// sends (event.key and event.keyCode are right), so hotkeys by code - digits, the capture of a key in the options - would
// never fire. Here the code comes from the virtual key; where the browser gives one, that one stays. Loaded by bridge.js.
const VK = {
	8: 'Backspace', 9: 'Tab', 12: 'Numpad5', 13: 'Enter', 16: 'ShiftLeft', 17: 'ControlLeft', 18: 'AltLeft', 19: 'Pause',
	20: 'CapsLock', 27: 'Escape', 32: 'Space', 33: 'PageUp', 34: 'PageDown', 35: 'End', 36: 'Home', 37: 'ArrowLeft',
	38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 44: 'PrintScreen', 45: 'Insert', 46: 'Delete', 91: 'MetaLeft',
	92: 'MetaRight', 106: 'NumpadMultiply', 107: 'NumpadAdd', 109: 'NumpadSubtract', 110: 'NumpadDecimal',
	111: 'NumpadDivide', 144: 'NumLock', 145: 'ScrollLock', 186: 'Semicolon', 187: 'Equal', 188: 'Comma', 189: 'Minus',
	190: 'Period', 191: 'Slash', 192: 'Backquote', 219: 'BracketLeft', 220: 'Backslash', 221: 'BracketRight',
	222: 'Quote', 226: 'IntlBackslash',
};

export function codeOfVk(vk) {
	if (vk >= 65 && vk <= 90) return `Key${String.fromCharCode(vk)}`;
	if (vk >= 48 && vk <= 57) return `Digit${vk - 48}`;
	if (vk >= 96 && vk <= 105) return `Numpad${vk - 96}`;
	if (vk >= 112 && vk <= 135) return `F${vk - 111}`;
	return VK[vk] || '';
}

const own = typeof KeyboardEvent !== 'undefined' && Object.getOwnPropertyDescriptor(KeyboardEvent.prototype, 'code');
if (own && own.get && own.configurable) {
	Object.defineProperty(KeyboardEvent.prototype, 'code', {
		...own,
		get() { return own.get.call(this) || (this.type === 'keypress' ? '' : codeOfVk(this.keyCode)); },
	});
}
