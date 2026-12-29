/** The picture of each repository, drawn from its name once and kept. */

import { picture } from '#lib/ui/draw.js';

const drawn = new Map<string, string>();

/** The picture of a repository, as an SVG. Only names of the configuration are asked for. */
export function pictureOf(repo: string): string {
	let svg = drawn.get(repo);
	if (svg === undefined) {
		svg = picture(repo);
		drawn.set(repo, svg);
	}
	return svg;
}
