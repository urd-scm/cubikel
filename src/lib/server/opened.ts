/**
 * The repositories made on the forge that the request being answered may read, each with the
 * token that reads it. The backend gives them for who asks: nothing here outlives a request,
 * so what one person may read is never read for another.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import type { OpenResponse } from '../gen/forge/repositories/v1/repositories_pb.js';
import type { MadeRepository } from '../people';

interface Opened {
	repository: MadeRepository;
	token: string;
}

const request = new AsyncLocalStorage<Map<string, Opened>>();

/** Answers a request, in which repositories can be opened. */
export function opening<T>(answer: () => Promise<T>): Promise<T> {
	return request.run(new Map(), answer);
}

/** Keeps a repository the backend opened, until the request is answered. */
export function keepOpened(answer: OpenResponse): MadeRepository | null {
	const { repository: of, token } = answer;
	if (!of) return null;
	const repository: MadeRepository = {
		name: of.name,
		owner: of.owner,
		description: of.description,
		public: of.public,
		changeable: of.changeable
	};
	request.getStore()?.set(of.name, { repository, token });
	return repository;
}

/** A repository the request opened; null for any other. */
export function openedNamed(name: string): Opened | null {
	return request.getStore()?.get(name) ?? null;
}
