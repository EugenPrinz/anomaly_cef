// item_view: the camera of the model. The page owns it: it draws the leader lines with the same numbers that Lua gives
// the engine (webui_item_view.script turned / apply_cam), so a line ends on its part in every frame.
//
// The model: meters from the center of its box, x right, y up, z the muzzle. The camera space: x right, y up, z forward;
// yaw 0 - the muzzle to the left. The center of the model is at (px, py, dist) meters; tan = tan(fov / 2), vertical.
// On the page the camera is { yaw, pitch (degrees), dist, x, y (CSS px of the model's center from the screen center) }.

export function rows(yaw, pitch) {
	const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180;
	const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
	const r = (x, y, z) => { const x1 = x * ca + z * sa, z1 = -x * sa + z * ca; return [x1, y * cb - z1 * sb, y * sb + z1 * cb]; };
	return [r(0, 0, 1), r(0, 1, 0), r(-1, 0, 0)];
}

// half of the turned box along the axis of the camera i (0 x, 1 y, 2 z)
const extent = (R, s, i) => (Math.abs(R[0][i]) * s.x + Math.abs(R[1][i]) * s.y + Math.abs(R[2][i]) * s.z) / 2;

// what of the camera the engine can do with this lens, and the projection of points with it
// lens { tan, fill, fit: the engine frames the whole box itself (a cell carries the distance) }
export function look(cam, lens, size, W, H) {
	const R = rows(cam.yaw, cam.pitch);
	const ez = extent(R, size, 2);
	let dist = cam.dist, d = dist, k = 1;
	if (lens.fit) {
		const f = lens.tan * lens.fill;
		d = Math.max(extent(R, size, 1) / f, extent(R, size, 0) * (H / W) / f, 0.01) + ez;
		dist = Math.max(dist, d);
		k = d / dist;
	} else {
		dist = d = Math.max(dist, ez * 1.08 + 0.01); // the camera stays out of the model
	}
	const scale = (H / 2) * k / lens.tan;
	const project = (p) => {
		const x = R[0][0] * p.x + R[1][0] * p.y + R[2][0] * p.z;
		const y = R[0][1] * p.x + R[1][1] * p.y + R[2][1] * p.z;
		const z = Math.max(d + R[0][2] * p.x + R[1][2] * p.y + R[2][2] * p.z, 0.01);
		// the offset of the center is in meters at its distance: a point nearer to the camera moves more
		return lens.fit
			? { x: W / 2 + cam.x + x * scale / z, y: H / 2 + cam.y - y * scale / z, z }
			: { x: W / 2 + (cam.x * lens.tan * d / (H / 2) + x) * scale / z, y: H / 2 - (-cam.y * lens.tan * d / (H / 2) + y) * scale / z, z };
	};
	const m = dist * lens.tan / (H / 2); // meters in a CSS px at the center of the model
	return { R, dist, project, send: { yaw: cam.yaw, pitch: cam.pitch, dist, px: cam.x * m, py: -cam.y * m } };
}

// the box of the model on the screen, CSS px, cut by the screen -> { x, y, w, h }
export function bounds(view, size, W, H) {
	let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
	for (const a of [-0.5, 0.5]) for (const b of [-0.5, 0.5]) for (const c of [-0.5, 0.5]) {
		const p = view.project({ x: a * size.x, y: b * size.y, z: c * size.z });
		x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
	}
	x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W, x1); y1 = Math.min(H, y1);
	return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

// the edge of the box of the model on the screen between two columns: hull(x0, x1, top) -> y, or null (it is not there)
export function outline(view, size) {
	const pts = [];
	for (const a of [-0.5, 0.5]) for (const b of [-0.5, 0.5]) for (const c of [-0.5, 0.5]) pts.push(view.project({ x: a * size.x, y: b * size.y, z: c * size.z }));
	return (x0, x1, top) => {
		let best = null;
		const take = (y) => { if (best === null || (top ? y < best : y > best)) best = y; };
		for (const p of pts) if (p.x >= x0 && p.x <= x1) take(p.y);
		// every pair of corners: the lines inside of the shape do not matter for its edge
		for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
			const p = pts[i], q = pts[j];
			for (const x of [x0, x1]) if ((p.x - x) * (q.x - x) < 0) take(p.y + (q.y - p.y) * (x - p.x) / (q.x - p.x));
		}
		return best;
	};
}

export const HOME = { yaw: 14, pitch: -9 };
export const PITCH_MAX = 85;

// the first look: the whole thing in the free part of the screen { x, y, w, h }. A weapon: from its side. Anything else:
// its long side across, else its front (z) to the eye; what lies flat is seen more from above
export function home(lens, size, free, W, H, gun) {
	const half = H / 2 / lens.tan;
	const x = free.x + free.w / 2 - W / 2, y = free.y + free.h / 2 - H / 2;
	if (!gun) {
		const yaw = size.z > size.x * 1.25 ? HOME.yaw : -72;
		const pitch = size.y < 0.45 * Math.min(size.x, size.z) ? -40 : -12;
		const R = rows(yaw, pitch);
		const dist = Math.max(extent(R, size, 0) * half / (free.w / 2 * 0.84), extent(R, size, 1) * half / (free.h / 2 * 0.72), Math.max(size.x, size.y, size.z) * 0.5);
		return { yaw, pitch, dist: dist + extent(R, size, 2), x, y };
	}
	const byW = (size.z / 2) * half / (free.w / 2 * 0.94);
	const byH = (size.y / 2) * half / (free.h / 2 * 0.62);
	// a wide lens (the hands layer) close to a long weapon would be inside it when it turns
	const dist = Math.max(byW, byH, size.z * 0.72) + size.x / 2;
	return { ...HOME, dist, x, y };
}
