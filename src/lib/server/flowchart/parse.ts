/**
 * Mermaid's flowcharts, read: the nodes, the links between them and the groups they are in.
 *
 * It reads what people write in READMEs: every direction, the classic shapes, links of each
 * kind with their labels, `&`, chains, and subgraphs. What only changes colours (`style`,
 * `classDef`…) and what would run or open something (`click`) is passed over. Anything else
 * throws `Unreadable`, and the page shows the text as it was written.
 */

/** A text that is not a flowchart this module reads. */
export class Unreadable extends Error {}

export type Direction = 'DOWN' | 'UP' | 'RIGHT' | 'LEFT';

export type Shape =
	| 'box'
	| 'round'
	| 'stadium'
	| 'subroutine'
	| 'cylinder'
	| 'circle'
	| 'double'
	| 'diamond'
	| 'hexagon'
	| 'flag'
	| 'lean-right'
	| 'lean-left'
	| 'trapezoid'
	| 'trapezoid-down';

/** A piece of text in one style. */
export interface Run {
	text: string;
	bold: boolean;
	italic: boolean;
}

/** A label: its lines, each made of runs. */
export type Label = Run[][];

export interface Node {
	id: string;
	label: Label;
	shape: Shape;
	/** The group it is in; null for none. */
	group: string | null;
}

export interface Group {
	id: string;
	label: Label;
	/** The way it asks to be laid out; null when it does not say. */
	direction: Direction | null;
	/** The group it is in; null for none. */
	group: string | null;
}

export type Tip = 'none' | 'arrow' | 'dot' | 'cross';

export interface Link {
	from: string;
	to: string;
	label: Label | null;
	line: 'solid' | 'dotted' | 'thick' | 'hidden';
	start: Tip;
	end: Tip;
}

export interface Flowchart {
	direction: Direction;
	nodes: Node[];
	groups: Group[];
	links: Link[];
}

/** The largest flowchart the forge draws: laying one out holds the server meanwhile. */
export const MAX_CHARS = 20_000;
export const MAX_NODES = 100;
export const MAX_LINKS = 200;
const MAX_DEPTH = 6;

const DIRECTIONS: Record<string, Direction> = {
	TB: 'DOWN',
	TD: 'DOWN',
	BT: 'UP',
	LR: 'RIGHT',
	RL: 'LEFT'
};

/** What opens a shape, the longest first, and what may close it. */
const SHAPES: [open: string, closes: [close: string, shape: Shape][]][] = [
	['(((', [[')))', 'double']]],
	['((', [['))', 'circle']]],
	['([', [['])', 'stadium']]],
	['[[', [[']]', 'subroutine']]],
	['[(', [[')]', 'cylinder']]],
	['{{', [['}}', 'hexagon']]],
	[
		'[/',
		[
			['/]', 'lean-right'],
			['\\]', 'trapezoid']
		]
	],
	[
		'[\\',
		[
			['\\]', 'lean-left'],
			['/]', 'trapezoid-down']
		]
	],
	['[', [[']', 'box']]],
	['(', [[')', 'round']]],
	['{', [['}', 'diamond']]],
	['>', [[']', 'flag']]]
];

const ENTITIES: Record<string, string> = {
	quot: '"',
	amp: '&',
	lt: '<',
	gt: '>',
	nbsp: '\u00a0',
	apos: "'"
};

function decode(text: string): string {
	return text.replace(/[&#](#?\w{1,8});/g, (whole, name: string) => {
		const digits = /^#?(\d+)$/.exec(name)?.[1];
		if (digits !== undefined) {
			const code = Number(digits);
			return code >= 32 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
				? String.fromCodePoint(code)
				: '';
		}
		return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : whole;
	});
}

/** A label from its source: `<b>`, `<i>` and `<br>` are read, other tags are dropped. */
export function readLabel(source: string): Label {
	const markdown = /^\s*`([\s\S]*)`\s*$/.exec(source);
	let text = markdown ? markdown[1] : source;
	if (markdown) {
		text = text.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*([^*]+)\*/g, '<i>$1</i>');
	}
	const lines: Label = [[]];
	let bold = 0;
	let italic = 0;
	for (const part of text.split(/(<\/?[a-zA-Z][^<>]*>|\\n|\r?\n)/)) {
		const tag = /^<(\/?)([a-zA-Z]+)/.exec(part);
		if (part === '\\n' || /^\r?\n$/.test(part) || tag?.[2].toLowerCase() === 'br') {
			lines.push([]);
		} else if (tag) {
			const step = tag[1] ? -1 : 1;
			if (/^(b|strong)$/i.test(tag[2])) bold = Math.max(0, bold + step);
			if (/^(i|em)$/i.test(tag[2])) italic = Math.max(0, italic + step);
		} else {
			const shown = decode(part).replace(/\s+/g, ' ');
			if (shown !== '')
				lines[lines.length - 1].push({ text: shown, bold: bold > 0, italic: italic > 0 });
		}
	}
	return lines.filter(
		(line, i) => line.some((run) => run.text.trim() !== '') || (i > 0 && i < lines.length - 1)
	);
}

const TIPS: Record<string, Tip> = { '<': 'arrow', '>': 'arrow', o: 'dot', x: 'cross' };
const tip = (sign: string | undefined): Tip => (sign ? (TIPS[sign] ?? 'none') : 'none');

class Reader {
	private at = 0;
	private readonly nodes = new Map<string, Node>();
	/** The ids written with a shape: these are nodes even if a group has the same id. */
	private readonly shaped = new Set<string>();
	private readonly groups = new Map<string, Group>();
	private readonly links: Link[] = [];
	private readonly open: Group[] = [];

	constructor(private readonly text: string) {}

	private take(pattern: RegExp): RegExpExecArray | null {
		pattern.lastIndex = this.at;
		const found = pattern.exec(this.text);
		if (found) this.at += found[0].length;
		return found;
	}

	private fail(): never {
		throw new Unreadable(`not read at character ${this.at + 1}`);
	}

	read(): Flowchart {
		const head = this.take(/\s*(?:flowchart|graph)(?:[ \t]+(TB|TD|BT|LR|RL))?[ \t]*(?=[;\n]|$)/y);
		if (!head) this.fail();
		for (;;) {
			this.take(/[\s;]+/y);
			if (this.at >= this.text.length) break;
			this.statement();
		}
		if (this.open.length > 0) this.fail();
		return this.finish(DIRECTIONS[head[1] ?? 'TB']);
	}

	private statement() {
		if (this.take(/(?:classDef|class|style|linkStyle|click|accTitle|accDescr)\b[^\n]*/y)) return;
		if (this.take(/end(?=[ \t]*(?:[;\n]|$))/y)) {
			if (!this.open.pop()) this.fail();
			return;
		}
		const direction = this.take(/direction[ \t]+(TB|TD|BT|LR|RL)(?=[ \t]*(?:[;\n]|$))/y);
		if (direction) {
			const group = this.open.at(-1);
			if (group) group.direction = DIRECTIONS[direction[1]];
			return;
		}
		if (this.take(/subgraph(?=[ \t;\n])/y)) {
			this.subgraph();
			return;
		}
		let from = this.some();
		for (;;) {
			this.take(/\s*/y);
			const link = this.link();
			if (!link) break;
			this.take(/\s*/y);
			const to = this.some();
			for (const a of from) for (const b of to) this.links.push({ ...link, from: a, to: b });
			if (this.links.length > MAX_LINKS) this.fail();
			from = to;
		}
		if (
			this.at < this.text.length &&
			!/[\s;]/.test(this.text[this.at - 1]) &&
			!/[;\n]/.test(this.text[this.at])
		) {
			this.fail();
		}
	}

	private subgraph() {
		const line = this.take(/[ \t]*([^\n;]*)/y)?.[1].trim() ?? '';
		const titled = /^([^\s"[\]]+)\s*\[(.*)\]$/.exec(line);
		const quoted = (text: string) => /^"(.*)"$/.exec(text.trim())?.[1] ?? text;
		const id = titled ? titled[1] : quoted(line) || `group ${this.groups.size + 1}`;
		if (this.groups.has(id) || this.open.length >= MAX_DEPTH) this.fail();
		const group: Group = {
			id,
			label: readLabel(titled ? quoted(titled[2]) : quoted(line)),
			direction: null,
			group: this.open.at(-1)?.id ?? null
		};
		this.groups.set(id, group);
		this.open.push(group);
	}

	/** Nodes joined by `&`, or one alone. */
	private some(): string[] {
		const ids = [this.node()];
		while (this.take(/\s*&\s*/y)) ids.push(this.node());
		return ids;
	}

	private node(): string {
		const id = this.take(/[\p{L}\p{N}_]+(?:[-./][\p{L}\p{N}_]+)*/uy)?.[0];
		if (id === undefined || this.text.startsWith('@', this.at)) this.fail();
		let node = this.nodes.get(id);
		if (!node) {
			node = { id, label: [[{ text: id, bold: false, italic: false }]], shape: 'box', group: null };
			this.nodes.set(id, node);
			if (this.nodes.size > MAX_NODES) this.fail();
		}
		node.group ??= this.open.at(-1)?.id ?? null;
		const shape = SHAPES.find(([start]) => this.text.startsWith(start, this.at));
		if (shape) {
			this.at += shape[0].length;
			const quoted = this.take(/\s*"([^"]*)"\s*/y);
			// Without quotes, the text ends at the first of the marks that close the shape.
			const ends = shape[1]
				.map(([close, name]) => ({ close, name, at: this.text.indexOf(close, this.at) }))
				.filter((end) => end.at >= 0)
				.sort((a, b) => a.at - b.at);
			const end = ends.at(0);
			if (!end || (quoted && end.at !== this.at)) this.fail();
			const source = quoted ? quoted[1] : this.text.slice(this.at, end.at);
			if (!quoted && /["\n]/.test(source)) this.fail();
			this.at = end.at + end.close.length;
			node.label = readLabel(source);
			node.shape = end.name;
			this.shaped.add(id);
		}
		this.take(/:::[\w,-]+/y);
		return id;
	}

	private link(): Omit<Link, 'from' | 'to'> | null {
		const found = this.take(/(<|[xo](?=--|==|-\.))?(-{2,}|={2,}|-\.+-|-\.|~{3,})([>xo])?/y);
		if (!found) return null;
		const [, first, body] = found;
		let last: string | undefined = found[3];
		const line = body.startsWith('~')
			? 'hidden'
			: body.startsWith('=')
				? 'thick'
				: body.startsWith('-.')
					? 'dotted'
					: 'solid';
		let label: Label | null = null;
		if (last === undefined && (body.length === 2 || body === '-.')) {
			// `-- text -->`: the text is inside the link.
			const rest = {
				solid: /([^\n]*?)-{2,}([>xo])?/y,
				thick: /([^\n]*?)={2,}([>xo])?/y,
				dotted: /([^\n]*?)\.+-([>xo])?/y,
				hidden: /(?!)()()/y
			}[line];
			const inside = this.take(rest);
			if (!inside) this.fail();
			label = readLabel(/^\s*"(.*)"\s*$/.exec(inside[1])?.[1] ?? inside[1]);
			last = inside[2];
		}
		const between = this.take(/\s*\|(?:\s*"([^"]*)"\s*|([^|\n]*))\|/y);
		if (between) label = readLabel(between[1] ?? between[2]);
		return {
			label: label && label.length > 0 ? label : null,
			line,
			start: tip(first),
			end: tip(last)
		};
	}

	private finish(direction: Direction): Flowchart {
		// A link may name a group: then the name is not a node's.
		const nodes = [...this.nodes.values()].filter((node) => !this.groups.has(node.id));
		for (const id of this.shaped) if (this.groups.has(id)) this.fail();
		const parents = new Map(
			[...nodes, ...this.groups.values()].map((one) => [one.id, one.group] as const)
		);
		const holds = (outer: string, inner: string) => {
			for (let at = parents.get(inner); at; at = parents.get(at)) if (at === outer) return true;
			return false;
		};
		// A link between a group and what it holds has no place to go.
		if (this.links.some(({ from, to }) => holds(from, to) || holds(to, from))) this.fail();
		if (nodes.length === 0) this.fail();
		// A group that holds nothing is not drawn.
		const groups = [...this.groups.values()];
		const empty = groups.filter((group) => !nodes.some((node) => holds(group.id, node.id)));
		if (empty.length > 0) this.fail();
		return { direction, nodes, groups, links: this.links };
	}
}

/** Whether a block of Mermaid is a flowchart, from its first word. */
export function isFlowchart(source: string): boolean {
	return /^(?:flowchart|graph)\b/.test(withoutNotes(source).trimStart());
}

/** The source without what is written before the diagram and without comments. */
function withoutNotes(source: string): string {
	return source
		.replace(/\r\n/g, '\n')
		.replace(/^\s*---\n[\s\S]*?\n---(?=\n)/, '')
		.replace(/^[ \t]*%%[^\n]*$/gm, '');
}

/** The flowchart a text describes; throws `Unreadable` for any other text. */
export function readFlowchart(source: string): Flowchart {
	if (source.length > MAX_CHARS) throw new Unreadable('too long');
	return new Reader(withoutNotes(source)).read();
}
