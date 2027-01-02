/** The states a room can tell. */
export type RoomState =
	'working' | 'planned' | 'ready' | 'landed' | 'clash' | 'failed' | 'private' | 'person';

/** A room that tells a state, as an SVG. Its colours are the tokens. */
export function sign(state: RoomState): string;

/** The size of a repository's picture. */
export const PICTURE: { width: number; height: number };

/**
 * The picture of a repository, drawn from its name: the same name always gives the same
 * picture in the same colours, whatever the machine. Urd's is in the kit's own. Takes some tens of milliseconds: keep the result.
 */
export function picture(name: string): string;

/**
 * A town as wide as a page, in the kit's own colours: the same seed always gives the same one.
 * Takes some tens of milliseconds: keep the result.
 */
export function banner(seed: string): string;

/** The sets of colours of the pictures: streets, what is done, walls, rooms. */
export const TOWNS: Record<string, [main: string, done: string, ink: string, paper: string]>;

/** The set a repository's picture is drawn in; null for Urd's own, the kit's. */
export function townColours(name: string): string | null;

/** The name Urd, drawn as walls, at rest. */
export function wordmark(): string;
