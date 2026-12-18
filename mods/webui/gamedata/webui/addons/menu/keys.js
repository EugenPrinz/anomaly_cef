// KeyboardEvent.code -> the key names of the engine (xr_level_controller.cpp: keyboards[]). The engine gives the pages
// the scan code of each key (webui.cpp dik_to_key), so `code` is the physical key whatever the layout - as DirectInput
// sees it. Mouse buttons: mouse1 left, mouse2 right, mouse3 middle (the engine sends these three to the pages).
const MAP = {
	Escape: 'kESCAPE', Minus: 'kMINUS', Equal: 'kEQUALS', Backspace: 'kBACK', Tab: 'kTAB', BracketLeft: 'kLBRACKET',
	BracketRight: 'kRBRACKET', Enter: 'kRETURN', ControlLeft: 'kLCONTROL', Semicolon: 'kSEMICOLON', Quote: 'kAPOSTROPHE',
	Backquote: 'kGRAVE', ShiftLeft: 'kLSHIFT', Backslash: 'kBACKSLASH', Comma: 'kCOMMA', Period: 'kPERIOD', Slash: 'kSLASH',
	ShiftRight: 'kRSHIFT', NumpadMultiply: 'kMULTIPLY', AltLeft: 'kLMENU', Space: 'kSPACE', CapsLock: 'kCAPITAL',
	NumLock: 'kNUMLOCK', ScrollLock: 'kSCROLL', NumpadSubtract: 'kSUBTRACT', NumpadAdd: 'kADD', NumpadDecimal: 'kDECIMAL',
	NumpadEnter: 'kNUMPADENTER', ControlRight: 'kRCONTROL', NumpadDivide: 'kDIVIDE', PrintScreen: 'kSYSRQ', AltRight: 'kRMENU',
	Home: 'kHOME', ArrowUp: 'kUP', PageUp: 'kPRIOR', ArrowLeft: 'kLEFT', ArrowRight: 'kRIGHT', End: 'kEND', ArrowDown: 'kDOWN',
	PageDown: 'kNEXT', Insert: 'kINSERT', Delete: 'kDELETE', MetaLeft: 'kLWIN', MetaRight: 'kRWIN', ContextMenu: 'kAPPS',
	Pause: 'kPAUSE', NumpadEqual: 'kNUMPADEQUALS', NumpadComma: 'kNUMPADCOMMA',
};

export function keyOfCode(code) {
	if (!code) return null;
	if (MAP[code]) return MAP[code];
	let m = /^Key([A-Z])$/.exec(code);
	if (m) return `k${m[1]}`;
	m = /^Digit(\d)$/.exec(code);
	if (m) return `k${m[1]}`;
	m = /^Numpad(\d)$/.exec(code);
	if (m) return `kNUMPAD${m[1]}`;
	m = /^F(\d{1,2})$/.exec(code);
	if (m && +m[1] >= 1 && +m[1] <= 15) return `kF${m[1]}`;
	return null;
}

export function keyOfMouse(button) {
	return { 0: 'mouse1', 2: 'mouse2', 1: 'mouse3', 3: 'mouse4', 4: 'mouse5' }[button] || null;
}
