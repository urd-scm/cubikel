// The one script of the forge. It gives each code block of a rendered Markdown file a button
// that copies it, and brings the page up to date while it is read. Without it a page does all
// it does, but for these two.
// Sent as it is written here, inside the page: the page's policy allows this text and no other.
document.addEventListener('DOMContentLoaded', () => {
	/** @param {string} path */
	const drawing = (path) =>
		`<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="${path}"/></svg>`;
	const COPY = drawing('M5 5h9v9H5zM11 5V2H2v9h3');
	const DONE = drawing('M2 8.5l4 4 8-9');

	/** @type {(button: Element, name: string, icon: string) => void} */
	const show = (button, name, icon) => {
		button.setAttribute('title', name);
		button.setAttribute('aria-label', name);
		button.innerHTML = icon;
	};

	/** @param {ParentNode} root */
	function addCopies(root) {
		for (const pre of root.querySelectorAll('.prose pre')) {
			const block = document.createElement('div');
			block.className = 'copyable';
			pre.replaceWith(block);
			const button = document.createElement('button');
			button.type = 'button';
			button.className = 'btn line icon sm copy';
			show(button, 'Copy', COPY);
			block.append(pre, button);
		}
	}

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

	/** @param {Element} button */
	async function press(button) {
		const pre = button.previousElementSibling;
		if (!pre) return;
		const done = await copy(pre);
		show(button, done ? 'Copied' : 'Selected: copy it with the keyboard', done ? DONE : COPY);
		button.classList.toggle('copied', done);
		setTimeout(() => {
			show(button, 'Copy', COPY);
			button.classList.remove('copied');
		}, 2000);
	}

	document.addEventListener('click', ({ target }) => {
		const button = target instanceof Element ? target.closest('.copyable > .copy') : null;
		if (button) void press(button);
	});
	addCopies(document);

	const found = document.getElementById('main');
	const kind = found?.dataset.live;
	if (!found || !kind) return;
	const main = found;

	/**
	 * What tells an element from those beside it: its id, or the first link of an item of a list.
	 * @param {Node | null} node
	 */
	function keyOf(node) {
		if (!(node instanceof Element)) return '';
		if (node.id) return `#${node.id}`;
		if (node.localName !== 'li' && node.localName !== 'tr') return '';
		return node.querySelector('a[href]')?.getAttribute('href') ?? '';
	}

	/** Whether someone is writing in it. @param {Node} node */
	function inUse(node) {
		if (!(node instanceof Element)) return false;
		if (node.contains(document.activeElement)) return true;
		const fields = [...node.querySelectorAll('input, textarea')];
		if (node.matches('input, textarea')) fields.push(node);
		return fields.some((field) => {
			const { value, defaultValue } = /** @type {HTMLInputElement} */ (field);
			return value !== defaultValue;
		});
	}

	/** Makes an element what another is, and keeps all that is the same. @type {(old: Element, next: Element) => void} */
	function become(old, next) {
		if (old.isEqualNode(next)) return;
		for (const { name } of [...old.attributes]) {
			// What the reader opened stays open.
			if (!next.hasAttribute(name) && name !== 'open') old.removeAttribute(name);
		}
		for (const { name, value } of next.attributes) {
			if (old.getAttribute(name) !== value) old.setAttribute(name, value);
		}
		const children = [...next.childNodes];
		/** @type {(one: Node, other: Node) => boolean} */
		const fits = (one, other) =>
			one.nodeType === other.nodeType &&
			one.nodeName === other.nodeName &&
			keyOf(one) === keyOf(other);
		let at = old.firstChild;
		for (const [i, child] of children.entries()) {
			// What is no longer there goes first, so that what follows it stays where it is.
			while (at && !children.slice(i).some((later) => fits(/** @type {Node} */ (at), later))) {
				const gone = at;
				at = at.nextSibling;
				if (!inUse(gone)) gone.remove();
			}
			/** @type {ChildNode | null} */
			let same = at;
			// One with a key may be further on.
			while (same && !fits(same, child)) same = keyOf(child) ? same.nextSibling : null;
			if (!same) {
				const made = document.importNode(child, true);
				if (made instanceof Element && made.localName === 'li') made.classList.add('arrived');
				old.insertBefore(made, at);
				continue;
			}
			if (same !== at && inUse(same)) {
				// Moved, it would lose the cursor: the ones before it go behind.
				while (at && at !== same) {
					const other = at;
					at = at.nextSibling;
					old.append(other);
				}
			}
			if (same === at) at = at.nextSibling;
			else old.insertBefore(same, at);
			if (same instanceof Element) become(same, /** @type {Element} */ (child));
			else if (same.nodeValue !== child.nodeValue) same.nodeValue = child.nodeValue;
		}
		while (at) {
			const gone = at;
			at = at.nextSibling;
			if (!inUse(gone)) gone.remove();
		}
	}

	let reading = false;
	let again = false;
	/** Reads the page again, and shows what changed. */
	async function refresh() {
		if (reading) {
			again = true;
			return;
		}
		reading = true;
		try {
			const answer = await fetch(location.href, { headers: { accept: 'text/html' } });
			// A page that is gone stays as it was read.
			if (answer.ok && !answer.redirected) {
				const next = new DOMParser().parseFromString(await answer.text(), 'text/html');
				const fresh = next.getElementById('main');
				if (fresh) {
					addCopies(fresh);
					become(main, fresh);
					document.title = next.title;
				}
			}
		} catch {
			// The network is away: the stream is opened again once it is back.
		}
		// Many changes at once are one.
		setTimeout(() => {
			reading = false;
			if (again && !document.hidden) void refresh();
			again = false;
		}, 1000);
	}

	if (kind === 'now-and-then') {
		setInterval(() => {
			if (!document.hidden) void refresh();
		}, 30_000);
		return;
	}

	/** @type {EventSource | null} */
	let stream = null;
	/** @type {ReturnType<typeof setTimeout> | undefined} */
	let timer;
	function listen() {
		if (stream || document.hidden) return;
		const at = new URL(location.href);
		at.searchParams.set('since', main.dataset.at ?? '');
		stream = new EventSource(at);
		stream.onmessage = () => void refresh();
		stream.onerror = () => {
			leave();
			timer = setTimeout(listen, 3000 + Math.random() * 2000);
		};
	}
	function leave() {
		clearTimeout(timer);
		stream?.close();
		stream = null;
	}
	// A page no one looks at asks for nothing, and catches up when it is looked at.
	document.addEventListener('visibilitychange', () => {
		clearTimeout(timer);
		if (document.hidden) timer = setTimeout(leave, 30_000);
		else listen();
	});
	addEventListener('pagehide', leave);
	addEventListener('pageshow', listen);
	listen();
});
