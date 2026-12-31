/** Reviews, as the pages show them. */

import type { RoomState } from './ui/draw.js';

export type ReviewState = 'open' | 'landed' | 'closed';

/** A review. Times are in seconds since the epoch. */
export interface ReviewView {
	number: number;
	title: string;
	author: string;
	workspace: string;
	/** The ref its work goes onto. */
	onto: string;
	state: ReviewState;
	made: number;
	ended: number | null;
	endedBy: string | null;
	/** The number of its latest version. */
	version: number;
	/** How many of its threads are not resolved. */
	openThreads: number;
}

/** What a review held at one time. */
export interface VersionView {
	number: number;
	made: number;
}

/** The room that tells the state of a review. */
export const ROOMS: Record<ReviewState, RoomState> = {
	open: 'person',
	landed: 'landed',
	closed: 'planned'
};
