// webui kit: scrolling, for every scroller of every page that loads the kit.
//
// 1. A list that scrolls becomes a layer of its own: Chromium draws its content once and moves it. Without it each step
// of the scroll drew the whole list anew, and beside the game (which holds the GPU) an inventory gave 25 pictures a second
// instead of 55-60. Not for every list from the start: a layer costs memory. A page that wants another will-change on it
// sets its own.
document.addEventListener('scroll', (e) => {
	const el = e.target;
	if (el instanceof HTMLElement && !el.style.willChange && getComputedStyle(el).willChange === 'auto') el.style.willChange = 'scroll-position';
}, { capture: true, passive: true });

// 2. The wheel at the end of a list. Chromium gives the wheel to one scroller until 500 ms pass without a notch; a
// first notch that nobody can follow (the list is at its end) takes the wheel for nobody, and the notches back do nothing
// for as long as they come. Such a notch is cancelled: the next one looks for its scroller anew.
function canScroll(el, dy) {
	if (el.scrollHeight <= el.clientHeight + 1) return false;
	const root = el === document.scrollingElement;
	const o = getComputedStyle(el).overflowY;
	if (root ? o === 'hidden' : !/auto|scroll/.test(o)) return false;
	return dy < 0 ? el.scrollTop > 0 : el.scrollTop < el.scrollHeight - el.clientHeight - 1;
}

document.addEventListener('wheel', (e) => {
	if (!e.cancelable || e.defaultPrevented || !e.deltaY || e.deltaX || e.ctrlKey || e.shiftKey) return;
	for (let el = e.target instanceof Element ? e.target : null; el; el = el.parentElement) if (canScroll(el, e.deltaY)) return;
	e.preventDefault();
}, { passive: false });
