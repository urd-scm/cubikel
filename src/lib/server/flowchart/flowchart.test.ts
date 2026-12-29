import { describe, expect, it } from 'vitest';
import { drawFlowchart } from './index';
import { layOut, type Box } from './layout';
import { MAX_LINKS, MAX_NODES, readFlowchart, readLabel, Unreadable } from './parse';

const read = (body: string) => readFlowchart(`flowchart LR\n${body}`);
const links = (body: string) =>
	read(body).links.map((l) => [l.from, l.to, l.line, l.start, l.end, l.label?.[0][0].text ?? null]);

describe('a flowchart read', () => {
	it('knows its direction, from either word that starts one', () => {
		expect(readFlowchart('graph TD\nA').direction).toBe('DOWN');
		expect(readFlowchart('flowchart RL\nA').direction).toBe('LEFT');
		expect(readFlowchart('flowchart\nA').direction).toBe('DOWN');
		expect(readFlowchart('graph BT; A-->B;').direction).toBe('UP');
	});

	it('knows the shapes', () => {
		const shapes = read(
			'a[x]\nb(x)\nc([x])\nd[[x]]\ne[(x)]\nf((x))\ng(((x)))\nh{x}\ni{{x}}\nj>x]\nk[/x/]\nl[\\x\\]\nm[/x\\]\nn[\\x/]'
		).nodes;
		expect(shapes.map((node) => node.shape)).toEqual([
			'box',
			'round',
			'stadium',
			'subroutine',
			'cylinder',
			'circle',
			'double',
			'diamond',
			'hexagon',
			'flag',
			'lean-right',
			'lean-left',
			'trapezoid',
			'trapezoid-down'
		]);
		for (const node of shapes)
			expect(node.label).toEqual([[{ text: 'x', bold: false, italic: false }]]);
	});

	it('knows the links, their tips and their labels', () => {
		expect(links('A-->B')).toEqual([['A', 'B', 'solid', 'none', 'arrow', null]]);
		expect(links('A --- B')).toEqual([['A', 'B', 'solid', 'none', 'none', null]]);
		expect(links('A -.-> B')).toEqual([['A', 'B', 'dotted', 'none', 'arrow', null]]);
		expect(links('A ==> B')).toEqual([['A', 'B', 'thick', 'none', 'arrow', null]]);
		expect(links('A <--> B')).toEqual([['A', 'B', 'solid', 'arrow', 'arrow', null]]);
		expect(links('A --o B')).toEqual([['A', 'B', 'solid', 'none', 'dot', null]]);
		expect(links('A x--x B')).toEqual([['A', 'B', 'solid', 'cross', 'cross', null]]);
		expect(links('A ~~~ B')).toEqual([['A', 'B', 'hidden', 'none', 'none', null]]);
		expect(links('A -->|yes| B')).toEqual([['A', 'B', 'solid', 'none', 'arrow', 'yes']]);
		expect(links('A -->|"a | b"| B')).toEqual([['A', 'B', 'solid', 'none', 'arrow', 'a | b']]);
		expect(links('A -- yes --> B')).toEqual([['A', 'B', 'solid', 'none', 'arrow', ' yes ']]);
		expect(links('A -. no .-> B')).toEqual([['A', 'B', 'dotted', 'none', 'arrow', ' no ']]);
	});

	it('follows chains and groups of nodes', () => {
		const ends = (body: string) => read(body).links.map((l) => `${l.from}${l.to}`);
		expect(ends('A --> B --> C')).toEqual(['AB', 'BC']);
		expect(ends('A & B --> C & D')).toEqual(['AC', 'AD', 'BC', 'BD']);
		expect(ends('A-->B; B-->C')).toEqual(['AB', 'BC']);
	});

	it('knows the subgraphs, and links that go to one', () => {
		const chart = read(
			'subgraph one["The first"]\n direction TB\n a --> b\n subgraph two\n  c\n end\nend\none --> d'
		);
		expect(chart.groups).toMatchObject([
			{ id: 'one', direction: 'DOWN', group: null },
			{ id: 'two', direction: null, group: 'one' }
		]);
		expect(chart.nodes.map((node) => [node.id, node.group])).toEqual([
			['a', 'one'],
			['b', 'one'],
			['c', 'two'],
			['d', null]
		]);
		expect(chart.links.at(-1)).toMatchObject({ from: 'one', to: 'd' });
	});

	it('passes over comments, colours and clicks', () => {
		const chart = readFlowchart(
			'---\ntitle: x\n---\n%%{init: {}}%%\nflowchart LR\n%% note\nA:::big --> B\nclassDef big fill:#f00\nclass A big\nstyle A fill:red\nlinkStyle 0 stroke:red\nclick A href "javascript:alert(1)"\n'
		);
		expect(chart.nodes.map((node) => node.id)).toEqual(['A', 'B']);
		expect(chart.links).toHaveLength(1);
	});

	it('reads lines, bold, italics and entities in a label', () => {
		expect(readLabel('<b>urd</b><br/>a &amp; b')).toEqual([
			[{ text: 'urd', bold: true, italic: false }],
			[{ text: 'a & b', bold: false, italic: false }]
		]);
		expect(readLabel('`**x** *y*`')[0].map((run) => [run.text, run.bold, run.italic])).toEqual([
			['x', true, false],
			[' ', false, false],
			['y', false, true]
		]);
		expect(readLabel('#quot;#35;')[0][0].text).toBe('"#');
	});

	it('refuses what it does not read, and what is too large', () => {
		for (const body of [
			'A[open',
			'A -->',
			'--> B',
			'end',
			'subgraph x\nA',
			'A@{ shape: cloud }',
			'A e1@--> B',
			'subgraph x\nA\nend\nx --> A',
			'subgraph x\nend',
			Array.from({ length: MAX_NODES + 1 }, (_, i) => `n${i}`).join('\n'),
			Array.from({ length: MAX_LINKS + 1 }, () => 'A --> B').join('\n')
		]) {
			expect(() => read(body), body.slice(0, 30)).toThrow(Unreadable);
		}
	});
});

const README = `flowchart LR
    git[("a git repository")]
    subgraph machine["A developer's machine"]
        cli["<b>urd</b><br/>command line,<br/>for people"]
        local[("local repository<br/>.urd")]
        node["<b>urd node</b><br/>the daemon"]
    end
    subgraph server["A server"]
        urdd["<b>urdd</b><br/>repositories"]
        data[("objects")]
    end
    git <-->|"import, export"| cli
    cli --- local
    cli --> node
    cli <-->|"Connect, gRPC"| urdd
    node <-->|"Connect, gRPC"| urdd
    urdd --- data
`;

describe('a flowchart laid out', () => {
	const holds = (outer: Box, inner: Box) =>
		inner.x >= outer.x &&
		inner.y >= outer.y &&
		inner.x + inner.width <= outer.x + outer.width &&
		inner.y + inner.height <= outer.y + outer.height;
	const apart = (a: Box, b: Box) =>
		a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

	it('puts each node in its group, away from the others', async () => {
		const placed = await layOut(readFlowchart(README));
		expect(placed.nodes).toHaveLength(6);
		expect(placed.links).toHaveLength(6);
		for (const [i, a] of placed.nodes.entries()) {
			for (const b of placed.nodes.slice(i + 1)) expect(apart(a, b)).toBe(true);
			for (const g of placed.groups) {
				expect(a.node.group === g.group.id ? holds(g, a) : apart(g, a)).toBe(true);
			}
		}
	});

	it('goes from its nodes to its nodes, in right angles', async () => {
		const placed = await layOut(readFlowchart(README));
		const touches = (b: Box, p: { x: number; y: number }) =>
			p.x >= b.x - 1 && p.x <= b.x + b.width + 1 && p.y >= b.y - 1 && p.y <= b.y + b.height + 1;
		for (const { from, to, points } of placed.links) {
			expect(from && touches(from, points[0])).toBe(true);
			expect(to && touches(to, points[points.length - 1])).toBe(true);
			for (let i = 1; i < points.length; i++) {
				const [dx, dy] = [points[i].x - points[i - 1].x, points[i].y - points[i - 1].y];
				expect(Math.min(Math.abs(dx), Math.abs(dy))).toBeLessThan(0.01);
			}
		}
	});

	it('lays a group that no link enters its own way', async () => {
		const row = await layOut(
			readFlowchart('flowchart TB\nsubgraph g\ndirection LR\na --> b\nend\ng --> c')
		);
		const [a, b] = row.nodes;
		expect(b.x).toBeGreaterThan(a.x + a.width);
		expect(Math.abs(a.y - b.y)).toBeLessThan(1);
	});
});

describe('a flowchart drawn', () => {
	it('is an SVG with classes only, that says what it shows', async () => {
		const svg = await drawFlowchart(README);
		expect(svg).toMatch(
			/^<svg class="least-\d+" [^>]*role="img" aria-label="Flowchart: a git repository to urd command line, for people \(import, export\);/
		);
		expect(svg).toContain('<tspan class="fc-b">urd</tspan>');
		expect(svg).not.toContain('style=');
		expect(svg).not.toMatch(/NaN|undefined|Infinity/);
	});

	it('keeps what its labels hold as text', async () => {
		const svg = await drawFlowchart(
			'flowchart LR\nA["<script>alert(1)</script> \' &lt;img src=x onerror=alert(1)&gt;"] -->|"1 < 2</text><a href=x>"| B["#lt;b#gt;"]\nsubgraph s["<svg onload=alert(1)>t"]\nC\nend\n'
		);
		expect(svg).not.toBeNull();
		const tags = new Set([...(svg ?? '').matchAll(/<\/?([a-zA-Z]+)/g)].map((m) => m[1]));
		expect([...tags].sort()).toEqual(['path', 'rect', 'svg', 'text']);
		expect(svg).toContain('&lt;img');
	});

	it('draws every shape and tip', async () => {
		const svg = await drawFlowchart(
			'flowchart TB\na([x]) --> b[[x]] --o c[(x)] --x d((x)) ==> e(((x))) -.-> f{x} <--> g{{x}} --> h>x] --> i[/x/] --> j[\\x\\] --> k[/x\\] --> l[\\x/] --> m(x)\n'
		);
		expect(svg?.match(/class="fc-node"/g)).toHaveLength(13);
		expect(svg).not.toMatch(/NaN|undefined|Infinity/);
	});

	it('is none for other diagrams and for what is not read', async () => {
		expect(await drawFlowchart('sequenceDiagram\nA->>B: hi\n')).toBeNull();
		expect(await drawFlowchart('flowchart LR\nA[open\n')).toBeNull();
		expect(await drawFlowchart('graphics\n')).toBeNull();
	});
});
