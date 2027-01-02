# Contributing to Cubikel

`src/` holds the web pages, in SvelteKit. `server/` holds the backend, `urd-forge`, in Rust. They
use only Urd's public API.

## Running it while you work

You need Node 22 and npm, Docker for a database, and Urd's `urd` and `urdd` binaries. To build them
from a checkout of [urd-vcs/urd](https://github.com/urd-vcs/urd) beside this one:

```sh
cargo build --release -p urdd -p urd-cli --manifest-path ../urd/Cargo.toml --target-dir .urd-target
```

Then make the fixture, a data folder of `urdd` with a few repositories, and serve it. Making it runs
`urdd` for a moment, on port 7790:

```sh
npm ci
npm run fixture                          # uses URD_BIN, default .urd-target/release
.urd-target/release/urdd serve .fixture/data &
FORGE_CONFIG=.fixture/forge.config.json npm run dev
```

It prints its address. The policy of the pages is only sent by a build: `npm run build`, then
`node build` with the same `FORGE_CONFIG`.

The backend, with a database for development:

```sh
docker compose up -d --wait
cat > server/forge.toml <<'END'
listen = "127.0.0.1:7800"
database = "postgres://forge:forge@127.0.0.1:5433/forge"
END
cd server
export SQLX_OFFLINE=true                 # compile without asking the database
cargo run -- serve
```

## Tests

```sh
npm run check        # types
npm run lint         # prettier and eslint
npm run test:unit -- --run
docker compose up -d --wait && (cd server && SQLX_OFFLINE=true cargo build)
npm run build && npm run fixture && npx playwright test
```

The unit tests cover the forge's logic: URLs and paths, revisions, history cursors, diffs and
their limits, Markdown, highlighting, configuration, and what its calls send.

The end-to-end tests browse every page of the fixture with Chromium, as a reader would, through
a built forge and a real `urdd` (Playwright starts both; `URD_BIN` names the folder of Urd's
binaries). The fixture holds hostile content on purpose: HTML and scripts in Markdown, in file
names and in messages, binary and large files, a merge, a ref and a tag of the same name. The
tests follow links, check that nothing hostile runs, and that the forge's token is in no
response. Its repository `regions` has two regions, `secret`, which the forge's user does not
read, and `shared`, which it reads: the tests check that the pages, diffs and raw answers of
`secret` hold none of its contents, and that `shared` is shown as any folder.

The tests of accounts run against the forge's backend and a real PostgreSQL
(`scripts/backend.mjs`), on a database made anew each time.

CI runs both, against an `urdd` built from the commit of Urd the client is generated from.

The backend has its own tests, against a real PostgreSQL and a real `urdd`, from the folder `URD_BIN`
names:

```sh
cd server && DATABASE_URL=postgres://forge:forge@127.0.0.1:5433/forge cargo test
```

## The pages

Every page is rendered on the server and works without a script. The only one sent,
`src/lib/page.js`, adds a button that copies a code block of a Markdown file, and keeps the page up
to date while it is read. Each page's policy allows that exact script and no other, no inline style
and nothing from another origin. The HTML of a Markdown file is reduced to a
list of harmless tags. Raw files are served as plain text, images or downloads, sandboxed.

They keep stable URLs: `/<repo>/tree/<rev>/<path>`, `/<repo>/blob/<rev>/<path>`,
`/<repo>/raw/<rev>/<path>`, `/<repo>/log/<rev>/<path>`, `/<repo>/changeset/<id>`, `/<repo>/refs`,
`/<repo>/tags`. A revision is a ref, a tag, the start of an id or an imported commit's id
(`git#1a2b3c4`).

A file of a region the reader has no right to is named, with its size and id, and not shown; its raw
bytes are refused.

## Live pages

A page of a repository asks for its own address as a stream of events (`src/lib/server/live.ts`).
The stream says that something changed, never what: the page is then read again, as what its reader
may see, and only what differs is replaced. What someone is writing, and what they opened, stays.

However many pages are read, each repository is watched once: its refs by a stream of the Urd
server, its workspaces by asking for them every few seconds, and what the forge keeps by a call that
waits in the backend, which PostgreSQL tells of each change (`NOTIFY`, by triggers: a new table
about a repository needs its own). A page in a tab no one looks at asks for nothing.

## Its look

`src/lib/ui` holds the parts of Urd's UI kit the forge uses: the design tokens (colours by day
and at night, sizes, fonts), the styles, a few components, and the drawings. They are copies:
they are made in the kit and not changed here. `src/app.css` adds what only the forge has.

Each repository has a picture, drawn from its name, in one of twelve sets of colours that the name
chooses too: the same name always gives the same one. Urd's own colours are kept for `urd`.

## Languages

The home of a repository shows the languages it is written in. Urd gives the names and sizes of
files; what counts as which language, and what is left out (data, prose, vendored folders,
generated files), is decided here, in `src/lib/languages.ts`. The count of a folder is kept under
its id, so after a commit only the folders that changed are read again.

## Diagrams

A `mermaid` block that holds a flowchart is drawn by the server, so that the page needs no
script (`src/lib/server/flowchart`). Other kinds of diagrams, and flowcharts it cannot read, show
as text. The Eclipse Layout Kernel (`elkjs`, under the EPL 2.0) places the boxes and the lines.

## The backend

It has what a forge knows that Urd doesn't: the accounts, the owners and the reviews. Its services
are defined in `proto/`, and it keeps everything in PostgreSQL.

The pages call it for the person who is signed in. The session is in a cookie no script reads, and
forms sent from another site are refused. To approve, land or open a repository, it asks the Urd
server for a token of that person, for minutes: everything is done and logged in their name, with
their own rights there, never more. The Urd server holds who reads and writes what, and refuses
everyone else, with `urd` as on the pages. To anyone else a private repository is answered as one
that isn't there.

Every query is in `server/src/store.rs` and the files of `server/src/store`, checked when compiling
against what `server/.sqlx` keeps of it. After changing a query, run `server/queries.sh` with a
`DATABASE_URL` whose schema is the one of `server/migrations`, and commit what changes.

## The client of Urd's API

`src/lib/gen` is generated with [buf](https://buf.build) and `protoc-gen-es` from Urd's
protocol at the commit `buf.gen.yaml` names. To follow another commit, change `ref` there,
run `npm run gen`, and commit what changes.
