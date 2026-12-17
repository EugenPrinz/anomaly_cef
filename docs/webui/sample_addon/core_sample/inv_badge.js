// [ext:webui] an extension of the page of the window "inventory" (whoever gives that page): the engine puts this
// script into its <head> (defer). It adds a badge to the page, to show that the extension runs.
document.addEventListener('DOMContentLoaded', () => {
	const b = document.createElement('div');
	b.textContent = 'extended by core_sample';
	b.style.cssText = 'position:fixed;left:50%;top:6px;transform:translateX(-50%);z-index:2147483646;padding:2px 10px;' +
		'font:12px monospace;color:#111;background:#d9a441;border-radius:3px;pointer-events:none';
	document.body.append(b);
});
