// [ext:webui] the script of hello.html (pages have no inline scripts: Content-Security-Policy script-src 'self')
	document.getElementById('close').onclick = () => window.webui && webui.close();
