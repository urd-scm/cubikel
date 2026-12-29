// Gives each code block of a rendered Markdown file a button that copies it.
// Sent as it is written here, inside the page: the page's policy allows this text and no other.
document.addEventListener('DOMContentLoaded', () => {
	/** @param {string} path */
	const drawing = (path) =>
		`<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="${path}"/></svg>`;
	const COPY = drawing('M5 5h9v9H5zM11 5V2H2v9h3');
	const DONE = drawing('M2 8.5l4 4 8-9');

	/**
	 * Copies the text, or selects the block and copies that where the clipboard is out of reach.
	 * @param {Element} pre
	 */
	async function copy(pre) {
		try {
			// Without the last line break, so that a command pasted in a terminal waits for Enter.
			await navigator.clipboard.writeText((pre.textContent ?? '').replace(/\n$/, ''));
			return true;
		} catch {
			// Pages that are not on HTTPS or localhost have no clipboard.
			getSelection()?.selectAllChildren(pre);
			return document.execCommand('copy');
		}
	}

	for (const pre of document.querySelectorAll('.prose pre')) {
		const block = document.createElement('div');
		block.className = 'copyable';
		pre.replaceWith(block);

		const button = document.createElement('button');
		button.type = 'button';
		button.className = 'btn line icon sm copy';
		/** @type {(name: string, icon: string) => void} */
		const show = (name, icon) => {
			button.title = name;
			button.setAttribute('aria-label', name);
			button.innerHTML = icon;
		};
		show('Copy', COPY);

		let timer = 0;
		const press = async () => {
			const done = await copy(pre);
			show(done ? 'Copied' : 'Selected: copy it with the keyboard', done ? DONE : COPY);
			button.classList.toggle('copied', done);
			clearTimeout(timer);
			timer = window.setTimeout(() => {
				show('Copy', COPY);
				button.classList.remove('copied');
			}, 2000);
		};
		button.addEventListener('click', () => void press());
		block.append(pre, button);
	}
});
