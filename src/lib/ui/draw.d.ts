/** The states a room can tell. */
export type RoomState =
	'working' | 'planned' | 'ready' | 'landed' | 'clash' | 'failed' | 'private' | 'person';

/** A room that tells a state, as an SVG. Its colours are the tokens. */
export function sign(state: RoomState): string;

/** The size of a repository's picture. */
export const PICTURE: { width: number; height: number };

/**
 * The picture of a repository, drawn from its name: the same name always gives the same
 * picture, whatever the machine. Takes some tens of milliseconds: keep the result.
 */
export function picture(name: string): string;

/** The name Urd, drawn as walls, at rest. */
export function wordmark(): string;
