# Cubikel

A web forge for [Urd](https://github.com/urd-scm/urd) repositories: browse files, history and
changesets with their diffs, served by an `urdd` server.

It uses only Urd's public API.

Work in progress: the forge reads repositories, it does not change them yet.

## What it shows

- the repositories of its configuration;
- a repository's home: its README, its files, the latest changes of `main`, its refs and tags;
- a folder at a revision, with the size of each entry and what each folder holds;
- a file at a revision, highlighted, with its raw bytes a link away; a binary or very large
  file is named, not shown;
- the history from a revision, of the whole repository or of a path, a page at a time;
- a changeset: its author, time, message and parents, and its changes file by file;
- the refs and the tags;
- the workspaces of a repository, where its work is done before it lands, and the reviews of them;
- the regions of a repository, folders whose files only their readers read: a file of a region
  the forge's token does not read is named, with its size and id, and not shown, its raw bytes
  are refused (403), and a diff says it is in a restricted region; the region's folder is
  marked in its listing. A region the token reads is shown as any other folder;
- a revision picker that takes a ref, a tag, the start of an id or an imported commit's id
  (`git#1a2b3c4`).

Pages keep stable URLs: `/<repo>/tree/<rev>/<path>`, `/<repo>/blob/<rev>/<path>`,
`/<repo>/raw/<rev>/<path>`, `/<repo>/log/<rev>/<path>`, `/<repo>/changeset/<id>`,
`/<repo>/refs`, `/<repo>/tags`.

Every page is rendered on the server and works without a script. The only one sent adds a
button that copies a code block of a Markdown file, and each page's policy allows that exact
script and no other, no inline style and nothing from another origin. The HTML of a Markdown
file is reduced to a list of harmless tags. Raw files are served
as plain text, images or downloads, sandboxed.

## Running it

You need Node 22 and npm, and Urd's `urd` and `urdd` binaries. To build them from a checkout
of [urd-scm/urd](https://github.com/urd-scm/urd):

```sh
cargo build --release -p urdd -p urd-cli --manifest-path ../urd/Cargo.toml --target-dir .urd-target
```

Then install, make the fixture (a data folder of `urdd` with four repositories, and a read
token minted on its key), and serve it. Making it runs `urdd` for a moment, on port 7790, to
write the repository with regions through it:

```sh
npm ci
npm run fixture                          # uses URD_BIN, default .urd-target/release
.urd-target/release/urdd serve .fixture/data &
npm run build
FORGE_CONFIG=.fixture/forge.config.json node build
```

The forge listens on <http://localhost:3000> (`PORT` and `HOST` change it; behind a proxy, set
`ORIGIN` to the public URL).

`npm run dev` serves it with reloads, at <http://localhost:5173>; the page policy is only
sent by a build.

### Configuration

A JSON file, `forge.config.json` in the working folder, or the file `FORGE_CONFIG` names:

```json
{
	"server": "http://127.0.0.1:7700",
	"token": "…",
	"repositories": [{ "name": "urd", "description": "Version control" }]
}
```

- `server`: the URL of the `urdd` server.
- `token` (or `tokenFile`, a file that holds it, relative to the configuration): the token
  the forge reads with, sent as `Authorization: Bearer`. The forge's server makes every call;
  the token never reaches a browser. Leave both out for a server that asks for none.
- `repositories`: the repositories to show, in order. A name may hold `/` (`team/app`).
  With a `serverName`, a repository has that name on the server and `name` on the forge; the
  backend's configuration has to say the same.
- `backend`: the URL of [the forge's backend](#the-backend), which has the accounts. Leave it out
  for a forge that only shows.
- `publicServer`: the URL people reach the Urd server at, if it isn't `server`; the page of an empty
  repository tells it;
- `outsideImages`: whether the forge fetches the images of READMEs that are on other sites, so
  that readers' browsers don't; `true` if left out. The forge asks only for images a page shows,
  at public addresses. With `false`, these images are links.

A key the forge does not know is an error.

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

`server/` is a Rust program, `urd-forge`, for what a forge knows that Urd doesn't. It has the
accounts and the reviews. Its services are defined in `proto/`, and it keeps
everything in PostgreSQL, 18 or later. A forge whose configuration names no `backend` works
without it: it shows repositories, and no one signs in.

The pages call it for the person who is signed in. Every action is a form, which works without
a script. The session is in a cookie no script reads, and forms sent from another site are
refused. Behind a proxy, set `ADDRESS_HEADER` (such as `x-forwarded-for`) so that tries are
counted by the address of each person, and not by the proxy's.

Anyone can make an account, unless an admin or the configuration says that only admins do. The
first account is an admin, and needs the code `urd-forge serve` prints while there is none. If
every admin is gone, `urd-forge admin NAME` makes another, and `urd-forge link NAME` a link to
choose a password.

```sh
docker compose up -d --wait              # a database for development
cat > server/forge.toml <<'END'
listen = "127.0.0.1:7800"
database = "postgres://forge:forge@127.0.0.1:5433/forge"
END
cd server
export SQLX_OFFLINE=true                 # compile without asking the database
cargo run -- serve
DATABASE_URL=postgres://forge:forge@127.0.0.1:5433/forge cargo test
```

With a table `[urd]` in its configuration, which names the Urd server, a token that reads it and the
repositories, the backend has reviews: the owner of a workspace asks for one, and it follows the
workspace until it lands. Its tests start a real `urdd`, from the folder `URD_BIN` names. Anyone signed in comments on
a review or on a line of it; a comment on a line stays with the version it was made on, and shows
under the line for as long as the file is the same.

To approve and land from the page, the backend also needs a credential that lets it act for people,
`mint_token_file`. It asks the Urd server for a token of the person, for a minute, for each thing
they do, so everything is done and logged in their name and with their own rights there, never more.
Who runs the server makes the credential, and the users with what they may do:

```sh
urdd token mint --user forge --op mint --repo app --ttl 90d > mint.token
urdd user add alice                      # the name of her account on the forge
urdd user grant alice --repo app --op write
```

People make repositories of their own, named `owner/name` after themselves or an organization they
run, when the backend has a last credential, `create_token_file`. It reaches the repositories made
with it, and no other:

```sh
urdd token mint --user forge --op create --op read --op users --op mint --op manage \
  --repo +created --ttl 90d > create.token
```

Each is public, read by anyone, or private, read by its owner alone: the person, or the members of
the organization. The Urd server holds who reads and writes what, and refuses everyone else, with
`urd` as on the pages; the forge only writes it there. To anyone else a private repository is
answered as one that isn't there. Its owner renames it, and the old address leads to the new one;
what they delete stays 30 days in a trash.

No one takes the name of such a user by signing up: an admin gives it. The rules of a ref
(`urd ref rules`) say what a review needs to land, and the server checks them.

The configuration is described in `server/src/config.rs`. Every query is in
`server/src/store.rs`, checked when compiling against what `server/.sqlx` keeps of it. After
changing a query, run `server/queries.sh` with a `DATABASE_URL` whose schema is the one of
`server/migrations`, and commit what changes.

## The client of Urd's API

`src/lib/gen` is generated with [buf](https://buf.build) and `protoc-gen-es` from Urd's
protocol at the commit `buf.gen.yaml` names. To follow another commit, change `ref` there,
run `npm run gen`, and commit what changes.

## License

Licensed under either of [Apache License, Version 2.0](LICENSE-APACHE) or
[MIT license](LICENSE-MIT) at your option.

The signs of models (`src/lib/assets/models.svg`) belong to their makers; the drawings are of
[Lobe Icons](https://github.com/lobehub/lobe-icons), under the MIT license.
