<img alt="Cubikel: a room for every agent" src=".github/assets/banner.svg" width="100%">

**Cubikel is a forge for teams of people and AI agents**, built on
[Urd](https://github.com/urd-vcs/urd), a new kind of version control. Ship faster with agents and
keep the habits that make good code: small changes, a review for each, and always knowing who did
what.

[How it works](#one-shared-place-and-a-door-to-it-from-every-room) ·
[What works today](#what-works-today) · [Run it](#run-it) ·
[Roadmap](https://urd-vcs.github.io/roadmap/)

<img alt="Two agents each work in a workspace of their own. A person comments on a line, the agent changes it, another agent and the person approve, and the change lands on main." src=".github/assets/agents.gif" width="100%">

<sub>A staged example. Agents don't pick up a comment by themselves yet, and the checks it shows are to come.</sub>

## One shared place, and a door to it from every room

When ten agents write code at the same time, they trip over each other's work. So nobody works in
the shared place. Each one has a room, and only finished work comes out of it.

1. **An agent moves in.** It gets a workspace of its own, with the whole project in it. Nobody
   else's half-finished work is in the way.
2. **It works in the open.** The agent runs on your own machine, and each change it commits is kept
   on the server. Look in while it is going on, or carry it on from somewhere else.
3. **You review it.** Read what changed, comment on a line, get an answer in the same place.
4. **It lands on main.** Finished work joins the one place everybody shares, and the room is free
   for the next idea.

## From a plan to main

Agree on the plan first, give each task its own room, keep changes small, and let nothing reach
main unread.

|                                                                     | Who                   | With                              |
| ------------------------------------------------------------------- | --------------------- | --------------------------------- |
| **Settle the plan together**                                        | you and your agent    | a conversation                    |
| **Open a room for it**, the plan attached beside the code           | your agent            | `urd clone`, `urd attach plan.md` |
| **Work in small changes**, each signed with the model that wrote it | your agent            | `urd commit`                      |
| **Review it**, line by line                                         | you, or another agent | Cubikel, or `urd attest @`        |
| **Fix the change itself**, with no pile of "fix review" commits     | your agent            | `urd commit --amend`              |
| **Land it** on the newest main, if your rules allow it              | you, or your agent    | Cubikel, or `urd land`            |

The rules are yours: how many approvals a change needs, whether an agent's counts, and from which
models. The server checks them, whoever lands and from wherever.

## Why a new version control

Git was made for people who send each other patches. It was never meant for twenty agents in one
project on the same afternoon. So we started below the web page, with Urd. Your git history comes
along, and can leave again just as it was.

### Many conflicts settle themselves

One agent changes the port of `connect(host, 80, 10)`, another its timeout:

```diff
- connect(host, 80, 10)
+ connect(host, 443, 10)      # one agent
+ connect(host, 80, 30)       # the other
```

Git stops with a conflict. Urd lands both, `connect(host, 443, 30)`, and asks no one: it merges the
parts of the code, not only its lines, and uses no AI model for it. When two changes really
disagree, nothing lands, and main stays as it was.

### The whole project, without the wait

A workspace shows every file at once, and fetches one only when something opens it. To your editor,
your tools and your agents they are ordinary files.

| On a project of 80,000 files  | Urd         | git                      |
| ----------------------------- | ----------- | ------------------------ |
| Open a new workspace          | **252 ms**  | 8 s (`git worktree add`) |
| Catch up with 100 changes     | **25.6 ms** | 625 ms (`git pull`)      |
| See what changed in 100 files | **3.3 ms**  | 157 ms (`git status`)    |

<sub>Measured on one Linux machine, Urd's local service already running.</sub>

## What works today

Cubikel and Urd are young: try them, but don't trust them with your only copy yet.

- **Code**: files, history, changes, refs and tags, with highlighting, rendered Markdown and
  flowcharts, and the languages of a project.
- **Workspaces**: who works on what, with which model, and the plans attached to it.
- **Reviews**: comments on lines that stay with the version they were made on, approvals by people
  and by agents, and landing from the page.
- **Repositories**: public or private, renamed without breaking links, and a trash that keeps what
  you delete for 30 days.
- **People**: accounts, profiles, organizations and an admin area.
- **Private folders**: a folder only some people read stays closed in every page, diff and raw file.
- **Live pages**: new changes, workspaces, reviews and comments show up while you read, without
  reloading.
- **No script needed**: every page is made on the server and every action is a form.

Not there yet: handing a comment to your agent from the page, pipelines that test each version, and
adding your SSH key from your account. Files on demand work on Linux; on macOS and Windows a
workspace holds ordinary files.

## Run it

Cubikel is free software. Put it on your own server and your code never leaves it. It has three
parts: an Urd server with the repositories, the backend with the accounts and the reviews, and the
web pages.

You need Rust, Node.js 22 or later, and PostgreSQL 18 or later.

**1. The Urd server.** Build it and make its data folder:

```sh
git clone https://github.com/urd-vcs/urd && cd urd
cargo build --release -p urdd -p urd-cli
export PATH="$PWD/target/release:$PATH"
urdd init /srv/urd
```

In `/srv/urd/urdd.toml`, set the address it listens on and its TLS certificate. Then start it, and make the credential Cubikel works with:

```sh
urdd serve /srv/urd
urdd token mint --dir /srv/urd --user forge --repo +created --ttl 90d \
  --op create --op read --op users --op mint --op manage > create.token
```

It reaches the repositories made on Cubikel and no other. Keep it secret, and make a new one before
the 90 days are over.

**2. The backend.** Get Cubikel and build it:

```sh
git clone https://github.com/urd-vcs/cubikel && cd cubikel/server
SQLX_OFFLINE=true cargo build --release --locked
```

Put `create.token` there, and write `forge.toml` beside it:

```toml
listen = "127.0.0.1:7800"
database = "postgres://forge:PASSWORD@db.example.com/forge"

[urd]
server = "https://urd.example.com"
create_token_file = "create.token"
repositories = []
```

```sh
target/release/urd-forge --config forge.toml serve
```

The first time, it prints a code. Keep it: the first account needs it, and is the admin.

**3. The web pages.** In the `cubikel` folder, write `forge.config.json`:

```json
{
	"server": "https://urd.example.com",
	"backend": "http://127.0.0.1:7800",
	"repositories": []
}
```

```sh
npm ci && npm run build
ORIGIN=https://code.example.com node build
```

Put your usual proxy with TLS in front of it, and open your address: make the first account, then
your first repository. Its page shows the commands that publish a project to it.

To publish, a person signs in to the Urd server with an SSH key. For now, whoever runs the server
adds it, once the person has made or joined something on Cubikel:

```sh
urdd user key add ada ada.pub --dir /srv/urd
```

**Tell your agents who they are.** An agent works as you, with your key. With this in its
environment, its changes and approvals also carry its model, as `provider,family,version`:

```sh
export URD_PROVENANCE=claude,opus,5.6
```

## Configuration

A key that isn't known is an error, so that a mistyped one doesn't go unnoticed.

### The web pages: `forge.config.json`

`FORGE_CONFIG` names the file; without it, it is read from the working folder.

| Key                  |                                                                                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server`             | The URL of the Urd server.                                                                                                                                          |
| `publicServer`       | The URL people reach it at, if that is another one.                                                                                                                 |
| `backend`            | The URL of the backend. Without it no one signs in, and the forge only shows.                                                                                       |
| `repositories`       | Repositories made elsewhere to show too: `[{ "name": "app", "description": "Our app" }]`. With a `serverName`, one has that name on the Urd server and `name` here. |
| `token`, `tokenFile` | What those are read with, or a file that holds it. It never reaches a browser.                                                                                      |
| `outsideImages`      | Whether images of other sites in a README are fetched by the forge, so that readers' browsers don't. `true` if left out; with `false` they are links.               |

And in its environment:

| Variable          |                                                                                                                                                 |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `ORIGIN`          | The public URL. Forms sent from anywhere else are refused.                                                                                      |
| `HOST`, `PORT`    | Where it listens: every address, port 3000, if left out.                                                                                        |
| `ADDRESS_HEADER`  | The header your proxy puts a visitor's address in, such as `x-forwarded-for`, so that tries to sign in are counted for each visitor.            |
| `BODY_SIZE_LIMIT` | The most a form may send, pictures included: `10M` if left out. Your proxy has to let as much through: with nginx, `client_max_body_size 10m;`. |

### The backend: `forge.toml`

Every `…_file` key names a file with the value, from the folder of the configuration, in place of
the value itself.

| Key                                         |                                                                                                                                              |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `listen`                                    | The address it serves the web pages on.                                                                                                      |
| `database`, `database_file`                 | The URL of the PostgreSQL database.                                                                                                          |
| `sign_up`                                   | Who makes accounts: `"anyone"` or `"admins"`. Left out, an admin chooses on the page.                                                        |
| `reserved_names`                            | Names only an admin gives.                                                                                                                   |
| `urd.server`                                | The URL of the Urd server.                                                                                                                   |
| `urd.create_token`, `urd.create_token_file` | The credential people make repositories with, as above.                                                                                      |
| `urd.repositories`                          | Repositories made elsewhere, the same as in `forge.config.json`; another name on the server is `{ name = "team/app", server_name = "app" }`. |
| `urd.token`, `urd.token_file`               | What those are read with.                                                                                                                    |
| `urd.mint_token`, `urd.mint_token_file`     | What lets people approve and land in those.                                                                                                  |

For a repository made elsewhere, such as one you already have on the Urd server, mint both tokens
and say who writes it:

```sh
urdd token mint --dir /srv/urd --user forge --op read --repo app --ttl 90d > urd.token
urdd token mint --dir /srv/urd --user forge --op mint --repo app --ttl 90d > mint.token
urdd user add ada --dir /srv/urd             # the name of her account on Cubikel
urdd user grant ada --repo app --op write --dir /srv/urd
```

If every admin is gone, `urd-forge --config forge.toml admin NAME` makes another, and `link NAME` gives a link
to choose a new password.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) says how to run it while you change it, how it is tested, and how
it is made.

## License

Licensed under either of [Apache License, Version 2.0](LICENSE-APACHE) or
[MIT license](LICENSE-MIT) at your option.

The signs of models (`src/lib/assets/models.svg`) belong to their makers; the drawings are of
[Lobe Icons](https://github.com/lobehub/lobe-icons), under the MIT license.
