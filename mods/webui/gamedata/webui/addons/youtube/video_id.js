// the id of a video from what the player typed: a link of YouTube of any kind, or the id itself; null - not a video.
// Only the id goes on: the address of the frame is always made here, nothing of the typed text gets into it.
const ID = /^[A-Za-z0-9_-]{11}$/;
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'www.youtube-nocookie.com', 'youtu.be']);

export function videoId(text) {
	const s = String(text ?? '').trim();
	if (ID.test(s)) return s;
	let u;
	try { u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
	if (!/^https?:$/.test(u.protocol) || !HOSTS.has(u.hostname)) return null;
	const parts = u.pathname.split('/').filter(Boolean);
	const id = u.hostname === 'youtu.be' ? parts[0]
		: ['embed', 'shorts', 'live', 'v'].includes(parts[0]) ? parts[1] : u.searchParams.get('v');
	return ID.test(id ?? '') ? id : null;
}

export const frameUrl = (id) => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1`;
