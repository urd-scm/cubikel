/** The names a revision can be chosen by: what the menu lists, marks and shows. */

import { isFullId, shortId } from './format';
import { readRevision } from './paths';

/** A ref or a tag, and the revision that names it in a URL. */
export interface NamedRevision {
	name: string;
	rev: string;
}

/** The refs and tags the menu lists: the first few of each. */
export interface Names {
	refs: NamedRevision[];
	tags: NamedRevision[];
}

/** A revision as a person reads it. */
export function revisionLabel(rev: string): string {
	const { workspace, rev: id } = readRevision(rev);
	if (workspace !== null) return `${shortId(id)} in ${workspace}`;
	if (isFullId(rev)) return shortId(rev);
	return rev.replace(/^(ref|tag)#/, '$1 ');
}

/**
 * Whether the revision of a page names this ref or tag. A name alone is the ref's when a ref
 * of the list has it.
 */
export function namesRevision(
	refs: NamedRevision[],
	rev: string,
	named: NamedRevision,
	kind: 'ref' | 'tag'
): boolean {
	if (rev === named.rev || rev === `${kind}#${named.name}`) return true;
	return kind === 'tag' && rev === named.name && !refs.some((r) => r.name === rev);
}

/** The names of refs with `main` first when the repository has it, at most `limit`. */
export function mainFirst(names: string[], hasMain: boolean, limit: number): string[] {
	const others = names.filter((name) => name !== 'main');
	return (hasMain ? ['main', ...others] : others).slice(0, limit);
}
