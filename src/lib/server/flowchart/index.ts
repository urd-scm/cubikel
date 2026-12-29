/** Mermaid's flowcharts, drawn by the server: a page needs no script to show one. */

import { createHash } from 'node:crypto';
import { draw, plain } from './draw';
import { layOut } from './layout';
import { isFlowchart, readFlowchart, type Flowchart } from './parse';

/** The most drawings kept in memory. */
const KEPT = 500;
const kept = new Map<string, Promise<string | null>>();

/** What a flowchart shows, in a sentence. */
function describe(chart: Flowchart): string {
	const names = new Map(
		[...chart.groups, ...chart.nodes].map((one) => [one.id, plain(one.label) || one.id])
	);
	const links = chart.links
		.filter((link) => link.line !== 'hidden')
		.map((link) => {
			const joins = link.start === 'none' && link.end === 'none' ? 'joined with' : 'to';
			const label = link.label ? ` (${plain(link.label)})` : '';
			return `${names.get(link.from) ?? ''} ${joins} ${names.get(link.to) ?? ''}${label}`;
		});
	const all = links.length > 0 ? links : chart.nodes.map((node) => names.get(node.id) ?? '');
	return `Flowchart: ${all.join('; ')}.`;
}

/** The SVG of a flowchart; null for a text that is not one the forge draws. */
export async function drawFlowchart(source: string): Promise<string | null> {
	if (!isFlowchart(source)) return null;
	const key = createHash('sha256').update(source).digest('hex');
	const hit = kept.get(key);
	const drawing = hit ?? make(source);
	// Most recently used last.
	kept.delete(key);
	kept.set(key, drawing);
	for (const oldest of kept.keys()) {
		if (kept.size <= KEPT) break;
		kept.delete(oldest);
	}
	return drawing;
}

async function make(source: string): Promise<string | null> {
	try {
		const chart = readFlowchart(source);
		return draw(await layOut(chart), describe(chart));
	} catch {
		// Not read, or not laid out: the page shows its text.
		return null;
	}
}
