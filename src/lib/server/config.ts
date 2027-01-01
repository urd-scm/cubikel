/**
 * The forge's configuration: the Urd server it reads, the token it reads with, and the
 * repositories it shows.
 *
 * A JSON file, `forge.config.json` in the working directory, or the file `FORGE_CONFIG`
 * names:
 *
 * ```json
 * {
 *   "server": "http://127.0.0.1:7700",
 *   "token": "…",
 *   "repositories": [{ "name": "urd", "description": "Version control" }]
 * }
 * ```
 *
 * The token is sent to the server as `Authorization: Bearer`, from the forge's server
 * only: it never reaches a browser. `tokenFile` may name a file that holds it instead.
 *
 * `"outsideImages": false` keeps the forge from fetching the images of READMEs that are on
 * other sites: they are links then.
 *
 * `"backend": "http://127.0.0.1:7800"` is the URL of the forge's backend, which has the
 * accounts. Without it no one signs in, and the forge only shows.
 *
 * `"publicServer"` is the URL people reach the Urd server at, if the forge reaches it at another:
 * the page of an empty repository tells it.
 *
 * A key the forge does not know is an error, not a warning: a mistyped key must not leave
 * the forge running without what it says.
 */

import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

/** A repository the forge shows. */
export interface Repository {
	/** Its name on the forge: lowercase letters, digits, `.`, `_`, `-`, separated by `/`. */
	name: string;
	/** Its name on the server, most often the same. */
	serverName: string;
	/** A line that says what it is; empty for none. */
	description: string;
}

/** The forge's configuration. */
export interface Config {
	/** The URL of the Urd server, without a trailing slash. */
	server: string;
	/** The URL people reach that server at, for the commands a page tells; most often the same. */
	publicServer: string;
	/** The token the forge reads with; null for a server that asks for none. */
	token: string | null;
	/** The repositories, in the order they are listed. */
	repositories: Repository[];
	/** Whether the forge fetches the images of READMEs that are on other sites. */
	outsideImages: boolean;
	/** The URL of the forge's backend, without a trailing slash; null for a forge without accounts. */
	backend: string | null;
}

/** Why a configuration is not valid. */
export class ConfigError extends Error {}

const NAME = /^[a-z0-9._-]+(\/[a-z0-9._-]+)*$/;

function fail(message: string): never {
	throw new ConfigError(message);
}

function onlyKeys(value: Record<string, unknown>, keys: string[], where: string) {
	for (const key of Object.keys(value)) {
		if (!keys.includes(key)) fail(`${where}\`${key}\` is not a key the forge knows`);
	}
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The URL `key` gives, without a trailing slash. */
function serverUrl(value: unknown, key: string, what: string): string {
	let url: URL;
	try {
		url = new URL(value as string);
	} catch {
		fail(`\`${key}\` must be the URL of ${what}`);
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') {
		fail(`\`${key}\` must be an http or https URL`);
	}
	if (url.search !== '' || url.hash !== '' || url.username !== '' || url.password !== '') {
		fail(`\`${key}\` must hold no query, fragment or credentials`);
	}
	return (value as string).replace(/\/+$/, '');
}

/**
 * Reads a configuration from its text. `readToken` reads the file `tokenFile` names.
 */
export function parseConfig(
	text: string,
	readToken: (file: string) => string = (file) => readFileSync(file, 'utf8')
): Config {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch (error) {
		fail(`the configuration is not JSON: ${(error as Error).message}`);
	}
	if (!isObject(value)) fail('the configuration must be an object');
	onlyKeys(
		value,
		['server', 'publicServer', 'token', 'tokenFile', 'repositories', 'outsideImages', 'backend'],
		''
	);

	const outsideImages = value.outsideImages ?? true;
	if (typeof outsideImages !== 'boolean') fail('`outsideImages` must be true or false');

	const server = serverUrl(value.server, 'server', 'the Urd server');
	const publicServer =
		value.publicServer === undefined
			? server
			: serverUrl(value.publicServer, 'publicServer', 'the Urd server');
	const backend =
		value.backend === undefined ? null : serverUrl(value.backend, 'backend', "the forge's backend");

	let token: string | null = null;
	if (value.token !== undefined && value.tokenFile !== undefined) {
		fail('give `token` or `tokenFile`, not both');
	}
	if (value.token !== undefined) {
		if (typeof value.token !== 'string' || value.token === '') fail('`token` must be a text');
		token = value.token;
	}
	if (value.tokenFile !== undefined) {
		if (typeof value.tokenFile !== 'string') fail('`tokenFile` must be a path');
		token = readToken(value.tokenFile).trim();
		if (token === '') fail('`tokenFile` names an empty file');
	}

	const list = value.repositories;
	if (!Array.isArray(list) || (list.length === 0 && backend === null)) {
		fail('`repositories` must list one repository or more, or none with a `backend`');
	}
	const seen = new Set<string>();
	const repositories = list.map((item: unknown, i): Repository => {
		const where = `\`repositories[${i}]\``;
		if (!isObject(item)) fail(`${where} must be an object`);
		onlyKeys(item, ['name', 'serverName', 'description'], `${where}: `);
		const named = (key: 'name' | 'serverName', given: unknown): string => {
			if (typeof given !== 'string' || !NAME.test(given) || given.split('/').some(dotted)) {
				fail(
					`\`repositories[${i}].${key}\` must be a repository's name: lowercase letters, digits, '.', '_', '-', separated by '/'`
				);
			}
			return given;
		};
		const name = named('name', item.name);
		const serverName = named('serverName', item.serverName ?? name);
		if (seen.has(name)) fail(`the repository ${name} is listed twice`);
		seen.add(name);
		const description = item.description ?? '';
		if (typeof description !== 'string') fail(`\`repositories[${i}].description\` must be a text`);
		return { name, serverName, description };
	});

	return { server, publicServer, token, repositories, outsideImages, backend };
}

/** A component of a name that is `.`, `..`, or ends with a dot, which Urd refuses. */
function dotted(component: string): boolean {
	return component.endsWith('.');
}

let loaded: Config | null = null;

/** The configuration of this process, read once from its file. */
export function config(): Config {
	if (loaded) return loaded;
	const file = resolve(process.env.FORGE_CONFIG ?? 'forge.config.json');
	let text: string;
	try {
		text = readFileSync(file, 'utf8');
	} catch (error) {
		throw new ConfigError(`can't read the configuration ${file}: ${(error as Error).message}`);
	}
	try {
		loaded = parseConfig(text, (tokenFile) =>
			readFileSync(resolve(dirname(file), tokenFile), 'utf8')
		);
	} catch (error) {
		throw new ConfigError(`${file}: ${(error as Error).message}`);
	}
	return loaded;
}
