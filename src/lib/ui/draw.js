// @ts-nocheck: its types are in draw.d.ts.
// Made from the scripts of draw/ in Urd's UI kit: change those, not this file.
// The one rule: a room has three walls and one open side, which faces main.
// Everything on the page is drawn by these functions; the same name gives the same picture.
const C = {
	main: 'var(--main)',
	wall: 'var(--ink)',
	paper: 'var(--paper)',
	agent: 'var(--agent)',
	person: 'var(--person)',
	clash: 'var(--clash)',
	done: 'var(--done)',
	fail: 'var(--fail)'
};

function random(seed) {
	let h = 2166136261;
	for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
	return () => {
		h = Math.imul(h ^ (h >>> 15), 2246822507);
		h = Math.imul(h ^ (h >>> 13), 3266489909);
		h ^= h >>> 16;
		return (h >>> 0) / 4294967296;
	};
}

// An agent: a square standing on its corner.
const diamond = (x, y, r) =>
	`<path d="M${x} ${y - r}l${r} ${r}l${-r} ${r}l${-r} ${-r}z" fill="${C.agent}"/>`;

// A planned wall: squares, evenly spaced, with one on every corner.
function squares(points, t) {
	const seen = new Map();
	for (let k = 1; k < points.length; k++) {
		const [x0, y0] = points[k - 1],
			[x1, y1] = points[k];
		const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / (t * 1.8)));
		for (let i = 0; i <= n; i++) {
			const x = +(x0 + ((x1 - x0) * i) / n).toFixed(2),
				y = +(y0 + ((y1 - y0) * i) / n).toFixed(2);
			seen.set(x + ' ' + y, `M${x - t / 2} ${y - t / 2}h${t}v${t}h${-t}z`);
		}
	}
	return `<path d="${[...seen.values()].join('')}" fill="${C.wall}"/>`;
}

// How much of a corner between two walls is cut, in cells. The cut has the slope of an agent.
// SCENE: rooms as scenery and large panels. SIGN: one room that tells a state, icons, the name.
const SCENE = 0.5,
	SIGN = 0.3;
function cut(points, c, closed = false) {
	const n = points.length,
		out = [],
		len = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
	points.forEach((p, i) => {
		if (!c || p[2] || (!closed && (i === 0 || i === n - 1))) return out.push(p);
		const a = points[(i + n - 1) % n],
			b = points[(i + 1) % n],
			d = Math.min(c, len(a, p) * 0.36, len(p, b) * 0.36);
		for (const q of [a, b])
			out.push([p[0] + ((q[0] - p[0]) * d) / len(p, q), p[1] + ((q[1] - p[1]) * d) / len(p, q)]);
	});
	return out;
}
const trace = (points, closed) =>
	'M' +
	points.map((p) => Math.round(p[0] * 100) / 100 + ' ' + Math.round(p[1] * 100) / 100).join('L') +
	(closed ? 'Z' : '');
const wall = (points, t, closed) =>
	`<path d="${trace(points, closed)}" fill="none" stroke="${C.wall}" stroke-width="${t}"/>`;
// Planned walls stop where the walls of the other rooms stop.
const shorten = (p, t) =>
	p.map((q, i) =>
		i && i < p.length - 1 ? q : [q[0], q[1] + (Math.sign((i ? p[i - 1] : p[1])[1] - q[1]) * t) / 2]
	);
let clips = 0;

// A planned room. gaps: its walls stand, with small gaps still to close. hollow: walls not filled in yet.
// thin: a line on the floor. squares: the first idea.
let PLAN = 'gaps';
function planned(line, t, u) {
	if (PLAN === 'squares') return squares(shorten(line, t), t);
	if (PLAN === 'thin') return wall(line, t * 0.36);
	if (PLAN === 'hollow')
		return (
			wall(line, t) +
			`<path d="${trace(line)}" fill="none" stroke="${C.main}" stroke-width="${t * 0.44}"/>`
		);
	const parts = [[line[0]]];
	for (let i = 1; i < line.length; i++) {
		const p = line[i - 1],
			q = line[i],
			len = Math.hypot(q[0] - p[0], q[1] - p[1]),
			at = (d) => [p[0] + ((q[0] - p[0]) * d) / len, p[1] + ((q[1] - p[1]) * d) / len];
		const slant = Math.abs(q[0] - p[0]) > 0.01 && Math.abs(q[1] - p[1]) > 0.01;
		if (!slant && len > t * 1.2) {
			const n = Math.max(1, Math.round(len / (u * 0.95))),
				hole = Math.min(t * 0.75, len * 0.3),
				piece = (len - n * hole) / (n + 1);
			for (let k = 1; k <= n; k++) {
				parts[parts.length - 1].push(at(k * piece + (k - 1) * hole));
				parts.push([at(k * (piece + hole))]);
			}
		}
		parts[parts.length - 1].push(q);
	}
	return `<path d="${parts.map((p) => trace(p)).join('')}" fill="none" stroke="${C.wall}" stroke-width="${t}"/>`;
}

// One room, in pixels. open: up, down or none. state: working, landed, planned, clash.
// A landed room keeps its walls and is full. Someone is an agent, a person, or failed.
function room({
	x,
	y,
	w,
	h,
	u = 48,
	open = 'down',
	state = 'working',
	done = 0,
	dots = [],
	sign = 1
}) {
	const t = u * 0.2,
		i = t / 2,
		l = x + i,
		r = x + w - i,
		a = y + i,
		b = y + h - i,
		closed = open === 'none';
	const line = cut(
		{
			down: [
				[l, y + h],
				[l, a],
				[r, a],
				[r, y + h]
			],
			up: [
				[l, y],
				[l, b],
				[r, b],
				[r, y]
			],
			none: [
				[l, a],
				[r, a],
				[r, b],
				[l, b]
			]
		}[open],
		u * SIGN,
		closed
	);
	const fill = { working: C.paper, clash: C.clash, landed: C.done }[state] || C.main,
		id = 'r' + clips++;
	const v = u * sign; // small rooms carry larger signs
	const at = dots
		.map(([dx, dy, who]) =>
			who === 'failed'
				? `<path d="M${x + dx * w - v * 0.14} ${y + dy * h - v * 0.14}l${v * 0.28} ${v * 0.28}m0 ${-v * 0.28}l${-v * 0.28} ${v * 0.28}" fill="none" stroke="${C.fail}" stroke-width="${v * 0.1}"/>`
				: who === 'person'
					? `<circle cx="${x + dx * w}" cy="${y + dy * h}" r="${v * 0.125}" fill="none" stroke="${C.person}" stroke-width="${v * 0.09}"/>`
					: diamond(x + dx * w, y + dy * h, v * 0.21)
		)
		.join('');
	const part = done
		? `<clipPath id="${id}"><path d="${trace(line, true)}"/></clipPath><rect clip-path="url(#${id})" x="${x}" y="${open === 'up' ? y + h * (1 - done) : y}" width="${w}" height="${h * done}" fill="${C.done}"/>`
		: '';
	return `<g class="room ${state}"><path d="${trace(line, true)}" fill="${fill}"/>${part}${state === 'planned' ? planned(line, t, u) : wall(line, t, closed)}${at}</g>`;
}

function svg(w, h, body, label = '') {
	return `<svg viewBox="0 0 ${w} ${h}" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}><rect width="${w}" height="${h}" fill="${C.main}"/>${body}</svg>`;
}

// One building instead of loose tiles: rooms share their walls, and may have a corner.
// A room fills from its back wall as the work advances, and is full when it lands.
// card: a large room that holds text, open to the right onto main.
// bands: where the rows of rooms are, [top, depth, from, to, open]; with open, every room of the row opens that way.
function plan({ seed, cols, rows, first = -1, card = null, bands = null }) {
	const rnd = random(seed),
		pick = (a) => a[Math.floor(rnd() * a.length)];
	const grid = new Map(),
		rooms = [],
		key = (x, y) => x + ',' + y;
	const put = (x, y, w, h, open, into) => {
		const cells = [];
		for (let i = x; i < x + w; i++) for (let j = y; j < y + h; j++) cells.push([i, j]);
		let room = into;
		if (!room) {
			room = { open, cells: [], state: 'working' };
			rooms.push(room);
		}
		for (const c of cells) {
			room.cells.push(c);
			grid.set(key(...c), room);
		}
		return room;
	};
	if (card) put(card.x, card.y, card.w, card.h, 'right').state = 'card';
	const row = (y, depth, start, end, open) => {
		let up = null,
			down = null;
		for (let x = start; x < end;) {
			const w = Math.min(pick([1, 2, 2, 3]), end - x);
			if (open) {
				put(x, y, w, depth, open);
				x += w;
				continue;
			}
			if (rnd() < 0.07) {
				x += 1;
				up = down = null;
				continue;
			}
			const join = (r) => (r && r.cells.length < 6 && rnd() < 0.38 ? r : null);
			if (depth === 4 || rnd() < 0.62) {
				const cut = 1 + Math.floor(rnd() * (depth - 1));
				up = put(x, y, w, cut, 'up', join(up));
				down = put(x, y + cut, w, depth - cut, 'down', join(down));
			} else if (rnd() < 0.5) {
				up = put(x, y, w, depth, 'up', join(up));
				down = null;
			} else {
				down = put(x, y, w, depth, 'down', join(down));
				up = null;
			}
			x += w;
		}
	};
	if (bands) {
		for (const b of bands) row(...b);
	} else
		for (let y = first; y < rows;) {
			const depth = pick([2, 3, 3, 4]);
			row(y, depth, -Math.floor(rnd() * 2), cols + 3);
			y += depth + 1;
		}
	for (const r of rooms) {
		const n = rnd(),
			given = r.state === 'card';
		r.state = given
			? 'card'
			: n < 0.56
				? 'working'
				: n < 0.8
					? 'landed'
					: n < 0.93
						? 'planned'
						: 'private';
		if (r.state === 'private' && r.cells.length === 1) r.state = 'landed'; // too small to close with someone inside
		const ys = r.cells.map((c) => c[1]);
		y0 = Math.min(...ys);
		y1 = Math.max(...ys) + 1;
		const deep = y1 - y0;
		r.done =
			r.state === 'landed'
				? 1
				: r.state === 'working'
					? pick(deep === 1 ? [0] : [0, 0.25, 0.38, 0.5, 0.62])
					: 0;
		r.who = [];
		if (r.state === 'working' || r.state === 'private') {
			const level = r.open === 'up' ? y1 - r.done * deep : y0 + r.done * deep;
			const step = r.done ? 0.42 : r.state === 'private' ? deep / 2 : deep > 1 ? 0.85 : 0.66,
				line = r.open === 'up' ? level - step : level + step;
			const clear = (x) =>
				[-0.42, 0.42].every((d) => {
					const n = grid.get(key(x, Math.floor(line + d)));
					return n === r || !n;
				});
			const xs = r.cells.filter((c) => c[1] === Math.floor(line) && clear(c[0])).map((c) => c[0]);
			const many = Math.min(xs.length, 1 + Math.floor(rnd() * xs.length * 0.8));
			for (let k = 0; k < many; k++) {
				const x = xs.splice(Math.floor(rnd() * xs.length), 1)[0],
					at = (d) => grid.get(key(x + d, Math.floor(line))) === r;
				r.who.push([x + 0.5 + (at(1) - at(-1)) * 0.12, line, rnd() < 0.16 ? 'person' : 'agent']);
			}
		}
	}
	return { grid, rooms, key };
}

// The outline of a room, clockwise: one entry per straight side, with whether it is a wall.
function outline(r, grid, key) {
	if (r.front !== undefined && !r.parts) {
		// a plain room of a town
		const { x0, y0, x1, y1 } = r,
			wall = (side) => r.front === null || side !== r.open;
		return [
			{ x0, y0, x1, y1: y0, dx: 0, dy: -1, wall: wall('up') },
			{ x0: x1, y0, x1, y1, dx: 1, dy: 0, wall: wall('right') },
			{ x0: x1, y0: y1, x1: x0, y1, dx: 0, dy: 1, wall: wall('down') },
			{ x0, y0: y1, x1: x0, y1: y0, dx: -1, dy: 0, wall: wall('left') }
		];
	}
	const from = new Map();
	for (const [x, y] of r.cells)
		for (const [x0, y0, x1, y1, dx, dy, side] of [
			[x, y, x + 1, y, 0, -1, 'up'],
			[x + 1, y, x + 1, y + 1, 1, 0, 'right'],
			[x + 1, y + 1, x, y + 1, 0, 1, 'down'],
			[x, y + 1, x, y, -1, 0, 'left']
		]) {
			const next = grid.get(key(x + dx, y + dy));
			if (next !== r)
				from.set(key(x0, y0), {
					x0,
					y0,
					x1,
					y1,
					dx,
					dy,
					wall:
						r.front !== undefined
							? side !== r.open || (dx ? x : y) !== r.front
							: !!next || side !== r.open || r.state === 'private'
				});
		}
	const all = [];
	let e = from.values().next().value;
	for (let k = 0; k < from.size; k++) {
		all.push(e);
		e = from.get(key(e.x1, e.y1));
	}
	const same = (p, q) => p.dx === q.dx && p.dy === q.dy && p.wall === q.wall;
	while (same(all[0], all[all.length - 1])) all.unshift(all.pop());
	const sides = [];
	for (const s of all) {
		const p = sides[sides.length - 1];
		if (p && same(p, s)) {
			p.x1 = s.x1;
			p.y1 = s.y1;
		} else sides.push({ ...s });
	}
	return sides;
}

// Places around a point, nearest first.
const NEAR = [];
for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) NEAR.push([i * 0.04, j * 0.04]);
NEAR.sort((p, q) => Math.hypot(...p) - Math.hypot(...q));

const AIR = 0.125; // the least space between a sign and anything else, for u = 1

// Whether a sign at x, y (in cells) is clear of the walls, of the open side and of the work already done.
function clear(x, y, kind, line, closed, level, u, across, cell = u) {
	const n = line.length;
	let inside = false;
	for (let i = 0; i < n; i++) {
		const [ax, ay] = line[i],
			[bx, by] = line[(i + 1) % n],
			dx = bx - ax,
			dy = by - ay,
			l = dx * dx + dy * dy || 1;
		if (ay > y * cell !== by > y * cell && x * cell < ax + ((y * cell - ay) / dy) * dx)
			inside = !inside;
		const k = Math.max(0, Math.min(1, ((x * cell - ax) * dx + (y * cell - ay) * dy) / l));
		const open = !closed && i === n - 1,
			slant = Math.abs(dx) > 0.01 && Math.abs(dy) > 0.01;
		const size = kind === 'person' ? 0.17 : slant ? 0.15 : 0.21;
		if (
			Math.hypot(x * cell - ax - k * dx, y * cell - ay - k * dy) <
			(size + AIR + (open ? 0 : 0.1)) * u
		)
			return false;
	}
	return (
		inside &&
		(level === null ||
			Math.abs((across ? x : y) - level) * cell >= ((kind === 'person' ? 0.17 : 0.21) + AIR) * u)
	);
}

// Each room keeps walls of its own, with a little of main between two rooms.
// The part of a shape beyond a level: what is already done in a room.
function beyond(points, axis, level, more) {
	const out = [],
		sees = (p) => (more ? p[axis] >= level : p[axis] <= level);
	points.forEach((p, i) => {
		const q = points[(i + 1) % points.length];
		if (sees(p)) out.push(p);
		if (sees(p) !== sees(q)) {
			const k = (level - p[axis]) / (q[axis] - p[axis]);
			out.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]);
		}
	});
	return out;
}

// joined: one shape per colour for the whole picture instead of several per room, which browsers show much faster.
function building({ u = 48, cell = u, made = null, joined = false, ...o }) {
	const all = { paper: '', busy: '', done: '', walls: '', agents: '', people: '', rest: '' },
		round = (v) => Math.round(v * 100) / 100;
	const { grid, rooms, key, road } = made || plan(o),
		t = u * 0.2,
		edge = road ? (road * u) / 2 : 0,
		inset = (road ? edge : u / 15) + t / 2;
	const apart = rooms
		.map((r) => {
			let sides = outline(r, grid, key);
			const first = sides.findIndex((s) => !s.wall),
				closed = first < 0; // start after the open side
			if (!closed) sides = [...sides.slice(first + 1), ...sides.slice(0, first + 1)];
			const off = (s) => (s.wall ? inset : edge),
				n = sides.length;
			const corner = (p, q) => {
				// where two sides meet, moved inwards
				let x = q.x0 * cell,
					y = q.y0 * cell;
				for (const s of [p, q]) {
					if (s.dx) x = q.x0 * cell - s.dx * off(s);
					if (s.dy) y = q.y0 * cell - s.dy * off(s);
				}
				return [x, y];
			};
			const points = sides.map((s, i) => corner(sides[(i + n - 1) % n], s));
			const line = cut(points, u * SCENE, closed),
				shape = trace(line, true);
			const across = r.open === 'left' || r.open === 'right',
				cells = r.front === undefined ? r.cells : null;
			const x0 = cells ? Math.min(...cells.map((c) => c[0])) : r.x0,
				x1 = cells ? Math.max(...cells.map((c) => c[0])) + 1 : r.x1;
			const y0 = cells ? Math.min(...cells.map((c) => c[1])) : r.y0,
				y1 = cells ? Math.max(...cells.map((c) => c[1])) + 1 : r.y1;
			const bright = () => ['working', 'private', 'card'].includes(r.state);
			const reach = () =>
				!r.done
					? null
					: across
						? r.open === 'left'
							? x1 - r.done * (x1 - x0)
							: x0 + r.done * (x1 - x0)
						: r.open === 'up'
							? y1 - r.done * (y1 - y0)
							: y0 + r.done * (y1 - y0);
			let level = reach();
			const placed = [],
				people = r.who.flatMap(([x, y, k]) => {
					// the nearest clear place, or nobody
					// Most of the time it is enough to step away from the straight walls and from the work already done.
					const far = (k === 'person' ? 0.17 : 0.21) + AIR,
						step = (side) => (edge + (side === r.open && !closed ? 0 : t) + far * u) / cell;
					let l = x0 + step('left'),
						m = x1 - step('right'),
						v = y0 + step('up'),
						w = y1 - step('down');
					if (level !== null) {
						const e = (far * u) / cell;
						if (r.open === 'left') m = Math.min(m, level - e);
						else if (r.open === 'right') l = Math.max(l, level + e);
						else if (r.open === 'up') w = Math.min(w, level - e);
						else v = Math.max(v, level + e);
					}
					if (l <= m && v <= w) {
						x = Math.max(l, Math.min(m, x));
						y = Math.max(v, Math.min(w, y));
					}
					const d = NEAR.find(
						([i, j]) =>
							placed.every(
								(p) =>
									Math.hypot(x + (i * u) / cell - p[0], y + (j * u) / cell - p[1]) * cell >=
									(0.42 + AIR) * u
							) &&
							clear(x + (i * u) / cell, y + (j * u) / cell, k, line, closed, level, u, across, cell)
					);
					if (d) placed.push([x + (d[0] * u) / cell, y + (d[1] * u) / cell]);
					return d ? [[...placed.at(-1), k]] : [];
				});
			if (r.state === 'working' && !people.length) {
				r.state = 'landed';
				r.done = 1;
				level = reach();
			} // no place for anybody: the work is over
			if (building.check) building.check(people, r, line, closed, level, u, cell);
			const full =
				r.done === 1
					? shape
					: r.done
						? trace(
								beyond(line, across ? 0 : 1, level * cell, r.open === 'left' || r.open === 'up'),
								true
							)
						: '';
			if (joined) {
				if (bright() && r.done !== 1) all[r.state === 'working' ? 'busy' : 'paper'] += shape;
				all.done += full;
				if (r.state === 'planned') all.rest += planned(line, t, u);
				else all.walls += trace(line, closed);
				for (const [x, y, k] of people) {
					const a = round(x * cell),
						b = round(y * cell),
						d = round(u * (k === 'person' ? 0.125 : 0.21));
					if (k === 'person')
						all.people += `M${a - d} ${b}a${d} ${d} 0 1 0 ${2 * d} 0a${d} ${d} 0 1 0 ${-2 * d} 0z`;
					else all.agents += `M${a} ${round(b - d)}l${d} ${d}l${-d} ${d}l${-d} ${-d}z`;
				}
				return '';
			}
			const who = people
				.map(([x, y, k]) =>
					k === 'person'
						? `<circle cx="${x * cell}" cy="${y * cell}" r="${u * 0.125}" fill="none" stroke="${C.person}" stroke-width="${u * 0.09}"/>`
						: diamond(x * cell, y * cell, u * 0.21)
				)
				.join('');
			const part = full && `<path d="${full}" fill="${C.done}"/>`;
			return (
				`<g class="room ${r.state}"><path d="${shape}" fill="${bright() ? C.paper : C.main}"/>${part}` +
				(r.state === 'working'
					? `<path class="rest" d="${shape}" fill="${C.done}" opacity="0"/>`
					: '') +
				(r.state === 'planned' ? planned(line, t, u) : wall(line, t, closed)) +
				`<g class="who">${who}</g></g>`
			);
		})
		.join('');
	const fill = (d, c, more = '') => d && `<path d="${d}" fill="${c}"${more}/>`,
		line = (d, c, w) => d && `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}"/>`;
	return joined
		? fill(all.paper, C.paper) +
				fill(all.busy, C.paper, ' class="busy"') +
				fill(all.done, C.done) +
				line(all.walls, C.wall, t) +
				all.rest +
				fill(all.agents, C.agent) +
				line(all.people, C.person, round(u * 0.09))
		: apart;
}
// The rows of rooms around a card: close to it above and below, and a corridor in front of its open side.
// right: the rows beyond that corridor, [top, depth].
function around(card, cols, bottom, right) {
	const end = card.x + card.w,
		half = Math.floor((card.h - 1) / 2),
		left = card.x - 2;
	return [
		[card.y - 3, 3, -1, end, 'up'],
		[card.y + card.h, bottom, -1, end, 'down'],
		...(card.x
			? [
					[card.y, half, left, card.x, 'down'],
					[card.y + half + 1, card.h - half - 1, left, card.x, 'up']
				]
			: []),
		...right.map(([y, depth]) => [y, depth, end + 1, cols])
	];
}

// A small town. Rooms fit together like stones in a wall, and the space between them is main: one road network,
// the same width everywhere. Every room opens onto it, whichever way it likes. The same seed always gives the same town.
// The map is one array of numbers: 0 nothing (a square), n the room n - 1.
const WAYS = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] };
const ROAD = 0.3; // width of the roads, for u = 1

// tries: how many walls of stones are laid before the best one is kept. Only that one gets its doors and people.
function town({ seed = Math.random(), cols, rows, card = null, tries = 6 }) {
	let best = null;
	for (let i = 0; i < tries; i++) {
		const t = lay(random(seed + '/' + i), cols, rows, card);
		if (!best || t.score < best.score) best = t;
	}
	return settle(best, cols, rows);
}

function lay(rnd, cols, rows, card) {
	const M = 4,
		W = cols + 2 * M,
		H = rows + 2 * M,
		map = new Int16Array(W * H),
		rooms = [];
	const int = (a, b) => a + ((rnd() * (b - a + 1)) | 0);
	const put = (r) => {
		rooms.push(r);
		const n = rooms.length,
			x0 = Math.max(0, r.x0 + M),
			x1 = Math.min(W, r.x1 + M),
			y1 = Math.min(H, r.y1 + M);
		for (let y = Math.max(0, r.y0 + M); y < y1; y++) map.fill(n, y * W + x0, y * W + x1);
	};
	if (card)
		put({
			state: 'card',
			open: 'right',
			x0: card.x,
			x1: card.x + card.w,
			y0: card.y,
			y1: card.y + card.h
		});

	// Stones are laid from one side to the other, always in the lowest place. Half of the walls are laid sideways.
	const side = rnd() < 0.5,
		P = (side ? rows : cols) + 2 * M,
		Q = side ? cols : rows,
		top = new Int16Array(P).fill(-M),
		squares = [];
	const cp = card ? (side ? card.y : card.x) + M : 0,
		cw = card ? (side ? card.h : card.w) : 0,
		cq = card ? (side ? card.x : card.y) : 0,
		ch = card ? (side ? card.w : card.h) : 0;
	const near = (a, b) => a !== b && a - b < 3 && b - a < 3;
	for (;;) {
		for (let p = cp; p < cp + cw; p++) if (top[p] === cq) top[p] = cq + ch;
		let q = Q,
			count = 0;
		for (let p = 0; p < P; p++)
			if (top[p] < q) {
				q = top[p];
				count = 1;
			} else if (top[p] === q && top[p - 1] !== q) count++;
		if (q >= Q) break;
		let a = 0,
			b;
		for (let n = (rnd() * count) | 0; ; a = b) {
			while (top[a] !== q) a++;
			b = a;
			while (b < P && top[b] === q) b++;
			if (!n--) break;
		}
		const R = b - a;
		let bad = 99,
			p0,
			p1,
			h;
		for (let k = 0; k < 14 && bad; k++) {
			const big = rnd() < 0.3,
				w = Math.min(R, rnd() < 0.06 ? 2 : big ? int(6, 9) : [3, 4, 4, 5, 6][(rnd() * 5) | 0]),
				s = rnd() < 0.5 ? a : b - w,
				e = s + w;
			const before = s ? top[s - 1] : 99,
				after = e < P ? top[e] : 99,
				level = rnd() < 0.5 ? (rnd() < 0.5 ? before : after) - q : 0;
			let d =
					level > 2 && level < 9
						? level
						: w === 2
							? int(4, 6)
							: big
								? int(5, 8)
								: [3, 4, 4, 5, 6][(rnd() * 5) | 0],
				wrong = 0;
			if (cw && q < cq && s < cp + cw && e > cp) {
				const room = cq - q;
				if (d > room || room - d < 3) d = room > 9 ? room >> 1 : room;
			}
			if (R - w && R - w < 3) wrong += 9;
			if (cw && q < cq + ch && (near(s, cp) || near(s, cp + cw) || near(e, cp) || near(e, cp + cw)))
				wrong += 9;
			if (near(before, q + d)) wrong += 2;
			if (near(after, q + d)) wrong += 2;
			if (Math.max(w, d) > 3 * Math.min(w, d)) wrong += 3;
			if (wrong < bad) {
				bad = wrong;
				p0 = s;
				p1 = e;
				h = d;
			}
		}
		top.fill(q + h, p0, p1);
		const r = side
				? { x0: q, x1: q + h, y0: p0 - M, y1: p1 - M }
				: { x0: p0 - M, x1: p1 - M, y0: q, y1: q + h },
			w = p1 - p0;
		// A few places stay empty: the squares of the town.
		if (
			Math.min(w, h) > 2 &&
			w * h < 26 &&
			rnd() < 0.13 &&
			squares.every((s) => Math.hypot(s.x0 - r.x0, s.y0 - r.y0) > 11)
		)
			squares.push(r);
		else put(r);
	}

	// How natural it looks: lower is better. Long straight roads, and twins side by side, count against it.
	let score = 0;
	for (let y = 1; y < rows; y++)
		for (let x = 0, run = 0, i = (y + M) * W + M; x < cols; x++, i++)
			if (map[i] === map[i - W]) run = 0;
			else if (++run > 12) score++;
	for (let x = 1; x < cols; x++)
		for (let y = 0, run = 0, i = M * W + x + M; y < rows; y++, i += W)
			if (map[i] === map[i - 1]) run = 0;
			else if (++run > 12) score++;
	const twin = (r, x, y) => {
		const n =
			x < cols + M && y < rows + M && x >= -M && y >= -M && rooms[map[(y + M) * W + x + M] - 1];
		if (n && n.x1 - n.x0 === r.x1 - r.x0 && n.y1 - n.y0 === r.y1 - r.y0) score += 3;
	};
	for (const r of rooms) {
		twin(r, r.x1, r.y0);
		twin(r, r.x0, r.y1);
	}
	score +=
		Math.abs(
			squares.filter((s) => s.x1 > 0 && s.y1 > 0 && s.x0 < cols && s.y0 < rows).length -
				(cols * rows) / 420
		) * 4;
	return { score, rnd, map, rooms, W, H, M };
}

// Doors, corners and people, for the rooms that are seen.
function settle({ score, rnd, map, rooms: all, W, H, M }, cols, rows) {
	const pick = (a) => a[(rnd() * a.length) | 0],
		ways = Object.keys(WAYS),
		back = { up: 'down', down: 'up', left: 'right', right: 'left' };
	const at = (x, y) =>
		x < -M || y < -M || x >= W - M || y >= H - M ? undefined : all[map[(y + M) * W + x + M] - 1];
	const rooms = all.filter((r) => r.x1 > 0 && r.y1 > 0 && r.x0 < cols && r.y0 < rows);
	// The rooms across the road on one side, in order.
	const across = (r, way) => {
		const [dx, dy] = WAYS[way],
			out = [];
		for (const b of r.parts || [r])
			for (let k = dx ? b.y0 : b.x0, end = dx ? b.y1 : b.x1; k < end; k++) {
				const n = dx ? at(dx > 0 ? b.x1 : b.x0 - 1, k) : at(k, dy > 0 ? b.y1 : b.y0 - 1);
				if (n && n !== r && n !== out[out.length - 1] && !out.includes(n)) out.push(n);
			}
		return out;
	};
	const whole = (r) => r.x0 >= -M && r.y0 >= -M && r.x1 <= W - M && r.y1 <= H - M;
	const low = (r) => Math.min(r.x1 - r.x0, r.y1 - r.y0),
		area = (r) => (r.parts || [r]).reduce((s, b) => s + (b.x1 - b.x0) * (b.y1 - b.y0), 0);

	// Some rooms join the one beside them, which gives them a corner.
	const gone = new Set();
	for (const r of rooms)
		if (r.state !== 'card' && !gone.has(r) && !r.parts && low(r) > 2 && rnd() < 0.14)
			for (const way of ways) {
				const beside = across(r, way),
					n = beside[0],
					tall = way === 'left' || way === 'right';
				if (
					beside.length !== 1 ||
					!whole(r) ||
					!whole(n) ||
					n.state === 'card' ||
					n.parts ||
					gone.has(n) ||
					low(n) < 3 ||
					area(r) + area(n) > 48
				)
					continue;
				const [a0, a1, b0, b1] = tall ? [r.y0, r.y1, n.y0, n.y1] : [r.x0, r.x1, n.x0, n.x1];
				if (!(a0 === b0 && b1 - a1 > 2) && !(a1 === b1 && a0 - b0 > 2)) continue;
				const k = all.indexOf(n) + 1;
				for (let y = Math.max(-M, r.y0); y < Math.min(H - M, r.y1); y++)
					for (let x = Math.max(-M, r.x0); x < Math.min(W - M, r.x1); x++)
						map[(y + M) * W + x + M] = k;
				n.parts = [{ ...n }, { ...r }];
				gone.add(r);
				n.x0 = Math.min(n.x0, r.x0);
				n.x1 = Math.max(n.x1, r.x1);
				n.y0 = Math.min(n.y0, r.y0);
				n.y1 = Math.max(n.y1, r.y1);
				break;
			}

	const out = rooms.filter((r) => !gone.has(r));
	for (const r of out) {
		const near = {};
		for (const w of ways) near[w] = across(r, w);
		// A door: never right in front of another one if there is a choice.
		if (r.state !== 'card' && rnd() > 0.04) {
			const free = ways.filter((w) => !near[w].some((n) => n.open === back[w])),
				alone = free.filter((w) => !near[w].some((n) => n.open === w));
			r.open = pick(alone.length && rnd() < 0.6 ? alone : free.length ? free : ways);
		}
		r.done = 0;
		r.who = [];
		r.level = null;
		if (r.state !== 'card') {
			// Who is where, and how far they are. Neighbours are rarely in the same state.
			const size = area(r),
				alike = (s) => ways.reduce((c, w) => c + near[w].filter((n) => n.state === s).length, 0),
				n = rnd(),
				narrow = low(r) < 3; // too narrow for anybody
			r.state = !r.open
				? narrow
					? 'landed'
					: 'private'
				: n < (narrow ? 0.4 : 0.13) && !alike('planned') && size > 5 && size < 24
					? 'planned'
					: n < 0.48 - 0.14 * alike('landed') || narrow
						? 'landed'
						: n > 0.95
							? 'private'
							: 'working';
			const flat = r.open === 'left' || r.open === 'right',
				a = flat ? r.x0 : r.y0,
				b = flat ? r.x1 : r.y1,
				first = r.open === 'up' || r.open === 'left';
			r.done =
				r.state === 'landed'
					? 1
					: r.state === 'working'
						? pick([0, 0.25, 0.38, 0.5, 0.6].filter((d) => (1 - d) * (b - a) >= 1.7))
						: 0;
			if (r.done && r.done < 1) r.level = first ? b - r.done * (b - a) : a + r.done * (b - a);
			if (r.state === 'working' || r.state === 'private') {
				let spots = [];
				for (const p of r.parts || [r])
					for (let y = p.y0 + 1; y < p.y1; y++)
						for (let x = p.x0 + 1; x < p.x1; x++) {
							const v = flat ? x : y;
							if (r.level === null || (first ? v < r.level - 0.5 : v > r.level + 0.5))
								spots.push([x, y]);
						}
				for (let k = 1 + ((rnd() * Math.min(5, size / 9)) | 0); k-- && spots.length;) {
					const p = pick(spots);
					r.who.push([p[0], p[1], rnd() < 0.16 ? 'person' : 'agent']);
					spots = spots.filter((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) >= 2);
				}
			}
		}
		r.front =
			!r.open || r.state === 'private'
				? null
				: { up: r.y0, down: r.y1 - 1, left: r.x0, right: r.x1 - 1 }[r.open];
		Object.defineProperty(r, 'cells', {
			configurable: true,
			get() {
				const c = [];
				for (const p of r.parts || [r])
					for (let y = p.y0; y < p.y1; y++) for (let x = p.x0; x < p.x1; x++) c.push([x, y]);
				return c;
			}
		});
	}
	return {
		score,
		road: ROAD,
		rooms: out,
		key: (x, y) => x * 4096 + y,
		grid: { get: (k) => at(Math.round(k / 4096), k - Math.round(k / 4096) * 4096) }
	};
}

// What the forge draws: a state, the picture of a repository, the name.
const STATES = {
	working: { done: 0.42, dots: [[0.5, 0.73]] },
	planned: { state: 'planned' },
	ready: { done: 0.84 },
	landed: { state: 'landed' },
	clash: { state: 'clash', dots: [[0.5, 0.55]] },
	failed: { dots: [[0.5, 0.55, 'failed']] },
	private: { open: 'none', dots: [[0.5, 0.5]] },
	person: { dots: [[0.5, 0.55, 'person']] }
};
const sign = (state) =>
	svg(120, 120, room({ x: 12, y: 12, w: 96, h: 96, open: 'down', sign: 1.6, ...STATES[state] }));

// The colours of a repository's picture. Urd keeps its own, the kit's; any other name chooses
// one of these sets: streets, what is done and the agents, walls, rooms.
const TOWNS = {
	corridor: ['#8ec9f0', '#a3303f', '#2b0d14', '#fdf3ea'],
	garden: ['#8fdcb8', '#d3452a', '#0f2a22', '#fdf6e6'],
	wisteria: ['#c3aef2', '#1f7a5c', '#1d1238', '#fbf5ea'],
	apricot: ['#ffb27a', '#2b5fa8', '#1a1b33', '#fdf5ec'],
	butter: ['#ffd166', '#b23a77', '#331226', '#fff8ea'],
	moss: ['#b5cf8e', '#9a4316', '#22260f', '#fbf6e4'],
	coral: ['#ff8f7d', '#14606b', '#0d2529', '#fdf4ea'],
	lagoon: ['#7fd6dc', '#c92f66', '#0c2a33', '#fdf5ee'],
	dune: ['#e3c39a', '#3c6e3a', '#2a1c10', '#fdf8ec'],
	dusk: ['#9fb4f5', '#c2571a', '#151a3a', '#fdf5e8'],
	citrus: ['#cfe06a', '#5a3fb5', '#1c1738', '#fbf8ea'],
	clay: ['#e79a83', '#4a3f9e', '#23142e', '#fdf3ea']
};
function townColours(name) {
	let h = 2166136261;
	for (const c of `lane ${name}`) h = Math.imul(h ^ c.codePointAt(0), 16777619);
	h ^= h >>> 15;
	h = Math.imul(h, 2246822507);
	h ^= h >>> 13;
	const sets = Object.keys(TOWNS);
	// On a forge where it belongs to an organization, its name has the owner before it.
	return name === 'urd' || name === 'urd/urd' ? null : sets[(h >>> 0) % sets.length];
}

const PICTURE = { width: 640, height: 160 };
function picture(name) {
	const u = 40,
		{ width, height } = PICTURE;
	const drawn =
		`<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMinYMid slice" aria-hidden="true" focusable="false"><path fill="${C.main}" d="M0 0h${width}v${height}H0z"/>` +
		building({
			u,
			cell: u / 2,
			joined: true,
			made: town({ seed: name, cols: (width / u) * 2, rows: (height / u) * 2 })
		}) +
		'</svg>';
	const set = townColours(name);
	if (!set) return drawn;
	const [main, done, ink, paper] = TOWNS[set];
	const own = { main, done, agent: done, ink, person: ink, paper };
	return drawn.replace(/var\(--(\w+)\)/g, (token, key) => own[key] ?? token);
}

// A town as wide as a page, in the kit's own colours. Its middle stays in view when it is cut.
const BANNER = { width: 1920, height: 240 };
function banner(seed) {
	const u = 48,
		{ width, height } = BANNER;
	return (
		`<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false"><path fill="${C.main}" d="M0 0h${width}v${height}H0z"/>` +
		building({
			u,
			cell: u / 2,
			joined: true,
			made: town({ seed, cols: (width / u) * 2, rows: (height / u) * 2 })
		}) +
		'</svg>'
	);
}

// At rest nothing in the name moves or is hidden: only the walls.
function wordmark() {
	const t = 18,
		c = SIGN * 60;
	return (
		`<svg viewBox="0 0 222 100" aria-hidden="true" focusable="false">` +
		wall(
			cut(
				[
					[9, 0],
					[9, 91],
					[75, 91],
					[75, 0]
				],
				c
			),
			t
		) +
		wall(
			[
				[107, 100],
				[107, 41],
				[140, 41]
			],
			t
		) +
		wall(
			cut(
				[
					[213, 0],
					[213, 91, 1],
					[159, 91],
					[159, 41],
					[213, 41]
				],
				c
			),
			t
		) +
		'</svg>'
	);
}

export { sign, picture, banner, wordmark, PICTURE, TOWNS, townColours };
