/** Where each part of a flowchart goes: placed by the Eclipse Layout Kernel, in right angles. */

import type { ELK, ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk.bundled.js';
import type { Direction, Flowchart, Group, Label, Link, Node, Shape } from './parse';
import { LINE, sizeOf, wrapped } from './text';

export interface Point {
	x: number;
	y: number;
}
export interface Box extends Point {
	width: number;
	height: number;
}
export interface PlacedNode extends Box {
	node: Node;
	label: Label;
}
export interface PlacedGroup extends Box {
	group: Group;
	label: Label;
}
export interface PlacedLink {
	link: Link;
	points: Point[];
	label: (Box & { text: Label }) | null;
	/** The shapes at its ends, which its line stops at. */
	from: PlacedNode | null;
	to: PlacedNode | null;
}
export interface Placed {
	width: number;
	height: number;
	groups: PlacedGroup[];
	nodes: PlacedNode[];
	links: PlacedLink[];
}

const MARGIN = 6;
let kernel: Promise<ELK> | null = null;

/** The kernel, loaded for the first drawing: it is large, and most pages need none. */
function getKernel(): Promise<ELK> {
	kernel ??= import('elkjs/lib/elk.bundled.js').then(({ default: Kernel }) => new Kernel());
	return kernel;
}

/** How much larger than its text a shape is. */
function shapeSize(shape: Shape, text: { width: number; height: number }) {
	const width = Math.max(text.width, 16) + 32;
	const height = Math.max(text.height, LINE) + 24;
	switch (shape) {
		case 'diamond':
			return { width: width + height, height: height + width / 2 };
		case 'circle':
		case 'double': {
			const side = Math.ceil(Math.hypot(text.width, text.height)) + (shape === 'double' ? 32 : 22);
			return { width: side, height: side };
		}
		case 'cylinder':
			return { width, height: height + 18 };
		case 'stadium':
		case 'hexagon':
		case 'flag':
			return { width: width + height / 2, height };
		case 'subroutine':
			return { width: width + 16, height };
		case 'lean-left':
		case 'lean-right':
		case 'trapezoid':
		case 'trapezoid-down':
			return { width: width + height, height };
		default:
			return { width, height };
	}
}

const across: Record<Direction, Direction> = {
	DOWN: 'RIGHT',
	UP: 'RIGHT',
	RIGHT: 'DOWN',
	LEFT: 'DOWN'
};

const spacing = {
	'elk.algorithm': 'layered',
	'elk.edgeRouting': 'ORTHOGONAL',
	// Things without links are put one beside the other.
	'elk.separateConnectedComponents': 'false',
	'elk.spacing.nodeNode': '28',
	'elk.spacing.edgeNode': '18',
	'elk.spacing.edgeEdge': '14',
	'elk.layered.spacing.nodeNodeBetweenLayers': '36',
	'elk.layered.spacing.edgeNodeBetweenLayers': '16',
	'elk.layered.spacing.edgeEdgeBetweenLayers': '14'
};

/** For what is laid out by itself: the order things are written in is kept. */
const ordered = { 'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES' };

/** Lays a flowchart out. */
export async function layOut(chart: Flowchart): Promise<Placed> {
	const groups = new Map(chart.groups.map((group) => [group.id, group]));
	const parentOf = new Map([...chart.nodes, ...chart.groups].map((one) => [one.id, one.group]));
	/** The groups around a thing, itself included when it is one. */
	const around = (id: string) => {
		const found = new Set<string>();
		for (
			let at: string | null | undefined = groups.has(id) ? id : parentOf.get(id);
			at;
			at = parentOf.get(at)
		) {
			found.add(at);
		}
		return found;
	};
	// A group no link enters is laid out by itself, its own way. A link that enters one makes
	// the groups around its end part of the whole, which flows one way.
	const entered = new Set<string>();
	for (const { from, to } of chart.links) {
		const [a, b] = [around(from), around(to)];
		for (const id of a) if (!b.has(id) && id !== from) entered.add(id);
		for (const id of b) if (!a.has(id) && id !== to) entered.add(id);
	}
	const labels = new Map(chart.nodes.map((node) => [node.id, wrapped(node.label)]));
	const inside = (parent: string | null, flow: Direction): ElkNode[] => [
		...chart.groups
			.filter((group) => group.group === parent)
			.map((group): ElkNode => {
				const alone = !entered.has(group.id);
				const own = alone ? (group.direction ?? across[flow]) : flow;
				const title = sizeOf(group.label);
				return {
					id: `g:${group.id}`,
					children: inside(group.id, own),
					layoutOptions: {
						...spacing,
						...(alone ? ordered : {}),
						'elk.hierarchyHandling': alone ? 'SEPARATE_CHILDREN' : 'INCLUDE_CHILDREN',
						'elk.direction': own,
						'elk.padding': `[top=${title.height > 0 ? title.height + 24 : 18},left=18,bottom=18,right=18]`,
						'elk.nodeSize.constraints': 'MINIMUM_SIZE',
						'elk.nodeSize.minimum': `(${title.width + 32},${title.height + 40})`
					}
				};
			}),
		...chart.nodes
			.filter((node) => node.group === parent)
			.map((node): ElkNode => ({
				id: `n:${node.id}`,
				...shapeSize(node.shape, sizeOf(labels.get(node.id) ?? []))
			}))
	];
	const name = (id: string) => (groups.has(id) ? `g:${id}` : `n:${id}`);
	/** The innermost group that is laid out by itself and holds both ends: its links are its own. */
	const homeOf = (link: Link): string => {
		const to = around(link.to);
		const shared = [...around(link.from)].find(
			(id) => to.has(id) && id !== link.from && id !== link.to
		);
		return shared === undefined ? 'root' : `g:${shared}`;
	};
	const root: ElkNode = {
		id: 'root',
		layoutOptions: {
			...spacing,
			...ordered,
			'elk.direction': chart.direction,
			'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
			'elk.json.shapeCoords': 'ROOT',
			'elk.json.edgeCoords': 'ROOT',
			'elk.padding': `[top=${MARGIN},left=${MARGIN},bottom=${MARGIN},right=${MARGIN}]`
		},
		children: inside(null, chart.direction)
	};
	const homes = new Map<string, ElkNode>();
	const visit = (one: ElkNode) => {
		homes.set(one.id, one);
		one.children?.forEach(visit);
	};
	visit(root);
	chart.links.forEach((link, i) => {
		const text = link.label && wrapped(link.label);
		const size = text && sizeOf(text);
		const home = homes.get(homeOf(link)) ?? root;
		(home.edges ??= []).push({
			id: String(i),
			sources: [name(link.from)],
			targets: [name(link.to)],
			labels: size
				? [
						{
							text: ' ',
							width: size.width + 12,
							height: size.height + 4,
							layoutOptions: {
								'elk.edgeLabels.inline': 'true',
								'elk.edgeLabels.placement': 'CENTER'
							}
						}
					]
				: []
		});
	});

	const placed = await (await getKernel()).layout(root);
	const result: Placed = {
		width: Math.ceil(placed.width ?? 0),
		height: Math.ceil(placed.height ?? 0),
		groups: [],
		nodes: [],
		links: []
	};
	const box = (one: { x?: number; y?: number; width?: number; height?: number }): Box => ({
		x: one.x ?? 0,
		y: one.y ?? 0,
		width: one.width ?? 0,
		height: one.height ?? 0
	});
	const nodes = new Map(chart.nodes.map((node) => [`n:${node.id}`, node]));
	const byId = new Map<string, PlacedNode>();
	const edges: ElkExtendedEdge[] = [];
	const collect = (one: ElkNode) => {
		edges.push(...(one.edges ?? []));
		for (const child of one.children ?? []) {
			const node = nodes.get(child.id);
			const group = groups.get(child.id.slice(2));
			if (node) {
				const at = { ...box(child), node, label: labels.get(node.id) ?? [] };
				byId.set(node.id, at);
				result.nodes.push(at);
			} else if (group) {
				result.groups.push({ ...box(child), group, label: group.label });
			}
			collect(child);
		}
	};
	collect(placed);
	for (const edge of edges) {
		const link = chart.links[Number(edge.id)];
		const section = edge.sections?.[0];
		if (!section) continue;
		const label = edge.labels?.[0];
		result.links.push({
			link,
			points: [section.startPoint, ...(section.bendPoints ?? []), section.endPoint],
			label: label && link.label ? { ...box(label), text: wrapped(link.label) } : null,
			from: byId.get(link.from) ?? null,
			to: byId.get(link.to) ?? null
		});
	}
	return result;
}
