/** Work in the repository `work` of the fixture, as `urd` would do it, over Connect's JSON. */

import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const SERVER = 'http://127.0.0.1:7790';
const REPO = 'work';

function urdd(...args: string[]): string {
	const program = join(process.env.URD_BIN ?? '.urd-target/release', 'urdd');
	return execFileSync(program, [...args, '--dir', '.fixture/data'], { encoding: 'utf8' });
}

/** Lets someone write the repository through the forge. */
export function letWrite(name: string) {
	urdd('user', 'add', name);
	urdd('user', 'grant', name, '--repo', REPO, '--op', 'write');
}

/** Someone who writes the repository. */
export class Worker {
	private readonly token: string;

	constructor(
		name: string,
		op: 'write' | 'admin' = 'write',
		private readonly repo = REPO
	) {
		const args = ['--user', name, '--repo', repo, '--op', op, '--ttl', '1h'];
		this.token = urdd('token', 'mint', ...args).trim();
	}

	private async call(method: string, body: object, service = 'urd.repo.v1.Repo'): Promise<unknown> {
		const answer = await fetch(`${SERVER}/${this.repo}/${service}/${method}`, {
			method: 'POST',
			headers: {
				authorization: `Bearer ${this.token}`,
				'content-type': 'application/json',
				'connect-protocol-version': '1'
			},
			body: JSON.stringify(body)
		});
		const text = await answer.text();
		if (!answer.ok) throw new Error(`${method}: ${answer.status} ${text}`);
		return JSON.parse(text) as unknown;
	}

	private async version(workspace: string): Promise<string> {
		const info = await this.call('WorkspaceInfo', { name: workspace });
		return (info as { workspace?: { version: string } }).workspace?.version ?? '0';
	}

	/** Commits a file on a workspace, made at the head of `main` if there is none. */
	async commit(
		workspace: string,
		path: string,
		text: string,
		message: string,
		model?: string,
		based = true
	) {
		const expected = await this.version(workspace);
		await this.call('CommitFiles', {
			workspace,
			expected,
			base: expected === '0' && based ? { ref: 'main' } : undefined,
			edits: [
				{
					path,
					put: { bytes: Buffer.from(text).toString('base64'), kind: 'FILE_KIND_REGULAR' }
				}
			],
			message,
			author: { name: 'Bob Worker', email: 'bob@example.com' },
			agent: model === undefined ? undefined : { model, id: 'desk-1', program: 'acme-cli/3.1' }
		});
	}

	async land(workspace: string, onto = 'main') {
		const expected = await this.version(workspace);
		await this.call('Land', { workspace, expected, onto });
	}

	/** Makes a ref where `main` is, whose rules ask approvals. */
	async makeRef(name: string, approvals: number) {
		const main = (await this.call('Reference', { name: 'main' })) as { ref: { head: string } };
		await this.call('MakeRef', {
			name,
			head: main.ref.head,
			rules: { approvals: { count: approvals, kind: 'approval' } }
		});
	}

	/** Publishes a first changeset in an empty repository: `main` is there from then on. */
	async begin(path: string, text: string) {
		await this.commit('start', path, text, 'Start', undefined, false);
		const { workspace } = (await this.call('WorkspaceInfo', { name: 'start' })) as {
			workspace: { head: string };
		};
		await this.call('MakeRef', { name: 'main', head: workspace.head });
	}

	async setOnto(workspace: string, onto: string) {
		await this.call('SetWorkspaceOnto', {
			name: workspace,
			onto,
			expected: await this.version(workspace)
		});
	}

	/** Attaches a text to a workspace. */
	async attach(workspace: string, kind: string, name: string, text: string) {
		const contents = [Buffer.from(text).toString('base64')];
		const { ids } = (await this.call('PutContents', { contents })) as { ids: string[] };
		const subject = { workspace };
		await this.call('Set', { subject, kind, name, content: ids[0] }, 'urd.attach.v1.Attachments');
	}

	async delete(workspace: string) {
		await this.call('DeleteWorkspace', {
			name: workspace,
			expected: await this.version(workspace)
		});
	}
}
