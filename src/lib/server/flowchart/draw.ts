/**
 * A flowchart drawn as SVG, in the page's own shapes: straight strokes and cut corners.
 *
 * Its colours are classes, for the page's policy forbids inline styles. The forge writes
 * every tag and number itself; the only text from the repository is labels, escaped.
 */

import { escapeHtml } from '../highlight';
import type { Box, Placed, PlacedLink, PlacedNode, Point } from './layout';
import type { Label, Tip } from './parse';
import { LINE } from './text';

const n = (value: number) => String(Math.round(value * 10) / 10);
const at = (points: Point[]) => points.map((p) => `${n(p.x)} ${n(p.y)}`).join('L');
const closed = (...points: [number, number][]) => `M${at(points.map(([x, y]) => ({ x, y })))}Z`;

/** The corner cut from a round box, and the bend of a line. */
const CUT = 9;
/** The height of a cylinder's lid. */
const LID = 9;

/** The outline of a node, and the strokes inside it. */
function outline({ x, y, width: w, height: h, node }: PlacedNode): {
	edge: string;
	inner?: string;
} {
	const [r, b, cx, cy] = [x + w, y + h, x + w / 2, y + h / 2];
	const lean = h / 2;
	switch (node.shape) {
		case 'round':
			return {
				edge: closed(
					[x + CUT, y],
					[r - CUT, y],
					[r, y + CUT],
					[r, b - CUT],
					[r - CUT, b],
					[x + CUT, b],
					[x, b - CUT],
					[x, y + CUT]
				)
			};
		case 'stadium': {
			const a = h / 2;
			return {
				edge: `M${n(x + a)} ${n(y)}H${n(r - a)}A${n(a)} ${n(a)} 0 0 1 ${n(r - a)} ${n(b)}H${n(x + a)}A${n(a)} ${n(a)} 0 0 1 ${n(x + a)} ${n(y)}Z`
			};
		}
		case 'circle':
		case 'double': {
			const ring = (a: number) =>
				`M${n(cx - a)} ${n(cy)}A${n(a)} ${n(a)} 0 1 1 ${n(cx + a)} ${n(cy)}A${n(a)} ${n(a)} 0 1 1 ${n(cx - a)} ${n(cy)}Z`;
			return { edge: ring(w / 2), inner: node.shape === 'double' ? ring(w / 2 - 5) : undefined };
		}
		case 'cylinder': {
			const lid = (sweep: 0 | 1, from: number, to: number, height: number) =>
				`M${n(from)} ${n(height)}A${n(w / 2)} ${n(LID)} 0 0 ${sweep} ${n(to)} ${n(height)}`;
			return {
				edge: `${lid(1, x, r, y + LID)}V${n(b - LID)}A${n(w / 2)} ${n(LID)} 0 0 1 ${n(x)} ${n(b - LID)}Z`,
				inner: lid(0, x, r, y + LID)
			};
		}
		case 'subroutine':
			return {
				edge: closed([x, y], [r, y], [r, b], [x, b]),
				inner: `M${n(x + 8)} ${n(y)}V${n(b)}M${n(r - 8)} ${n(y)}V${n(b)}`
			};
		case 'diamond':
			return { edge: closed([cx, y], [r, cy], [cx, b], [x, cy]) };
		case 'hexagon':
			return {
				edge: closed(
					[x + lean / 2, y],
					[r - lean / 2, y],
					[r, cy],
					[r - lean / 2, b],
					[x + lean / 2, b],
					[x, cy]
				)
			};
		case 'flag':
			return { edge: closed([x, y], [r, y], [r, b], [x, b], [x + lean / 2, cy]) };
		case 'lean-right':
			return { edge: closed([x + lean, y], [r, y], [r - lean, b], [x, b]) };
		case 'lean-left':
			return { edge: closed([x, y], [r - lean, y], [r, b], [x + lean, b]) };
		case 'trapezoid':
			return { edge: closed([x + lean, y], [r - lean, y], [r, b], [x, b]) };
		case 'trapezoid-down':
			return { edge: closed([x, y], [r, y], [r - lean, b], [x + lean, b]) };
		default:
			return { edge: closed([x, y], [r, y], [r, b], [x, b]) };
	}
}

/** How far inside its box a shape's edge is, where a line meets the box at `p`. */
function gap(placed: PlacedNode, p: Point, sideways: boolean): number {
	const { x, y, width: w, height: h, node } = placed;
	const [dx, dy] = [Math.abs(p.x - (x + w / 2)), Math.abs(p.y - (y + h / 2))];
	const arc = (a: number, d: number) => a - Math.sqrt(Math.max(0, a * a - d * d));
	// The share of the height above the point, for sides that lean.
	const down = Math.min(1, Math.max(0, (p.y - y) / h));
	const left = p.x < x + w / 2;
	switch (node.shape) {
		case 'diamond':
			return sideways ? (dy / (h / 2)) * (w / 2) : (dx / (w / 2)) * (h / 2);
		case 'circle':
		case 'double':
			return arc(w / 2, sideways ? dy : dx);
		case 'stadium':
			return sideways ? arc(h / 2, dy) : arc(h / 2, Math.max(0, dx - (w - h) / 2));
		case 'cylinder':
			return sideways ? 0 : LID - LID * Math.sqrt(Math.max(0, 1 - (dx / (w / 2)) ** 2));
		case 'hexagon':
			return sideways ? (dy / (h / 2)) * (h / 4) : 0;
		case 'flag':
			return sideways && left ? (1 - dy / (h / 2)) * (h / 4) : 0;
		case 'lean-right':
			return sideways ? (left ? 1 - down : down) * (h / 2) : 0;
		case 'lean-left':
			return sideways ? (left ? down : 1 - down) * (h / 2) : 0;
		case 'trapezoid':
			return sideways ? (1 - down) * (h / 2) : 0;
		case 'trapezoid-down':
			return sideways ? down * (h / 2) : 0;
		default:
			return 0;
	}
}

/** The direction from a point to another, as a step of one. */
function step(from: Point, to: Point): Point {
	const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
	return { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
}
const move = (p: Point, by: Point, times: number) => ({
	x: p.x + by.x * times,
	y: p.y + by.y * times
});

/** What a line ends with, drawn at `p` for a line that comes along `by`. */
function drawTip(tip: Tip, p: Point, by: Point): string {
	const side = { x: -by.y, y: by.x };
	const back = move(p, by, -10);
	if (tip === 'arrow') {
		return `<path class="fc-tip" d="M${at([p, move(back, side, 5.5), move(back, side, -5.5)])}Z"/>`;
	}
	if (tip === 'dot') {
		const c = move(p, by, -5);
		return `<circle class="fc-tip" cx="${n(c.x)}" cy="${n(c.y)}" r="5"/>`;
	}
	if (tip === 'cross') {
		const c = move(p, by, -7);
		const arm = (s: number, t: number) => move(move(c, by, 5 * s), side, 5 * t);
		return `<path class="fc-line" d="M${at([arm(-1, -1), arm(1, 1)])}M${at([arm(-1, 1), arm(1, -1)])}"/>`;
	}
	return '';
}

/** A line through points, its bends cut as corners are. */
function bent(points: Point[]): string {
	const path = [points[0]];
	for (let i = 1; i < points.length - 1; i++) {
		const [a, p, b] = [points[i - 1], points[i], points[i + 1]];
		const cut = Math.min(
			CUT,
			Math.hypot(p.x - a.x, p.y - a.y) / 2,
			Math.hypot(b.x - p.x, b.y - p.y) / 2
		);
		path.push(move(p, step(p, a), cut), move(p, step(p, b), cut));
	}
	path.push(points[points.length - 1]);
	return `M${at(path)}`;
}

function drawLink({ link, points: route, from, to }: PlacedLink): string {
	if (link.line === 'hidden') return '';
	const points = [...route];
	const last = points.length - 1;
	const reach = (end: number, next: number, node: PlacedNode | null) => {
		if (!node) return;
		const by = step(points[next], points[end]);
		points[end] = move(points[end], by, gap(node, points[end], Math.abs(by.x) > Math.abs(by.y)));
	};
	reach(0, 1, from);
	reach(last, last - 1, to);
	const [out, into] = [step(points[1], points[0]), step(points[last - 1], points[last])];
	const tips = drawTip(link.start, points[0], out) + drawTip(link.end, points[last], into);
	// The line stops inside its arrow, so that its end does not show past the point.
	const short = (tip: Tip) => (tip === 'arrow' || tip === 'dot' ? 8 : 0);
	points[0] = move(points[0], out, -short(link.start));
	points[last] = move(points[last], into, -short(link.end));
	const kind = link.line === 'solid' ? '' : ` fc-${link.line}`;
	return `<path class="fc-line${kind}" d="${bent(points)}"/>${tips}`;
}

/** A label, centred on a point. */
function drawLabel(label: Label, x: number, y: number, kind = ''): string {
	const top = y - (label.length * LINE) / 2 + 15;
	return label
		.map((line, i) => {
			const runs = line.map((run, r) => {
				let text = run.text;
				if (r === 0) text = text.trimStart();
				if (r === line.length - 1) text = text.trimEnd();
				const style = [run.bold && 'fc-b', run.italic && 'fc-i'].filter(Boolean).join(' ');
				return style ? `<tspan class="${style}">${escapeHtml(text)}</tspan>` : escapeHtml(text);
			});
			return `<text class="fc-text${kind}" x="${n(x)}" y="${n(top + i * LINE)}">${runs.join('')}</text>`;
		})
		.join('');
}

const middle = ({ x, y, width, height }: Box) => [x + width / 2, y + height / 2] as const;

/** The whole text of a label, for those who cannot see the drawing. */
export const plain = (label: Label) =>
	label
		.map((line) => line.map((run) => run.text).join(''))
		.join(' ')
		.replace(/\s+/g, ' ')
		.trim();

/** The least a wide drawing is shrunk to: its text is then about 10 pixels high. */
const SHRINK = 0.68;

/**
 * The class that keeps a drawing from shrinking further, in steps of 5rem: its size cannot be
 * a style, which the page's policy forbids.
 */
function least(width: number): string {
	const step = Math.floor((width * SHRINK) / 80);
	return step > 30 ? 'least-whole' : `least-${Math.max(step, 0)}`;
}

/** The drawing, as a string of SVG named by `name`. */
export function draw(placed: Placed, name: string): string {
	const groups = placed.groups.map(
		(g) =>
			`<path class="fc-group" d="${closed([g.x, g.y], [g.x + g.width, g.y], [g.x + g.width, g.y + g.height], [g.x, g.y + g.height])}"/>` +
			drawLabel(g.label, g.x + g.width / 2, g.y + 12 + (g.label.length * LINE) / 2, ' fc-title')
	);
	const labels = placed.links.flatMap(({ label }) => {
		if (!label) return [];
		const [x, y] = middle(label);
		return `<rect class="fc-label" x="${n(label.x)}" y="${n(label.y)}" width="${n(label.width)}" height="${n(label.height)}"/>${drawLabel(label.text, x, y)}`;
	});
	const nodes = placed.nodes.map((node) => {
		const { edge, inner } = outline(node);
		const [x, y] = middle(node);
		// A cylinder's text is under its lid.
		const lower = node.node.shape === 'cylinder' ? LID : 0;
		return `<path class="fc-node" d="${edge}"/>${inner ? `<path class="fc-inner" d="${inner}"/>` : ''}${drawLabel(node.label, x, y + lower, ' fc-in')}`;
	});
	return `<svg class="${least(placed.width)}" viewBox="0 0 ${placed.width} ${placed.height}" width="${placed.width}" height="${placed.height}" role="img" aria-label="${escapeHtml(name)}">${[...groups, ...placed.links.map(drawLink), ...labels, ...nodes].join('')}</svg>`;
}
