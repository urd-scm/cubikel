#!/usr/bin/env node
// Serves the forge's backend for the end-to-end tests, on a database made anew.
//
//   node scripts/backend.mjs
//
// `FORGE_DATABASE` names a PostgreSQL server (default: the one of compose.yaml), on which the
// database `forge_e2e` is dropped and made again with psql. `FORGE_BACKEND` names the program
// (default `server/target/debug/urd-forge`). What it prints, the code of the first account
// included, is kept in `.fixture/backend.log`, for the tests.

import { execFileSync, spawn } from 'node:child_process';
import { createWriteStream, writeFileSync } from 'node:fs';

const server = process.env.FORGE_DATABASE ?? 'postgres://forge:forge@127.0.0.1:5433';
const program = process.env.FORGE_BACKEND ?? 'server/target/debug/urd-forge';

for (const sql of ['DROP DATABASE IF EXISTS forge_e2e WITH (FORCE)', 'CREATE DATABASE forge_e2e']) {
	execFileSync('psql', [`${server}/forge`, '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql], {
		stdio: ['ignore', 'ignore', 'inherit'],
		env: { ...process.env, PGOPTIONS: '--client-min-messages=warning' }
	});
}
writeFileSync(
	'.fixture/backend.toml',
	`listen = "127.0.0.1:7795"\ndatabase = "${server}/forge_e2e"\nreserved_names = ["kept"]

[urd]
server = "http://127.0.0.1:7790"
token_file = "forge.token"
mint_token_file = "mint.token"
create_token_file = "create.token"
repositories = ["work"]
`
);
const backend = spawn(program, ['--config', '.fixture/backend.toml', 'serve'], {
	stdio: ['ignore', 'pipe', 'inherit']
});
backend.stdout.pipe(createWriteStream('.fixture/backend.log'));
backend.on('exit', (code) => process.exit(code ?? 1));
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => backend.kill(signal));
