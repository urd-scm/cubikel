-- The repositories made on the forge, beside those its configuration names: these have an id.
ALTER TABLE repositories
    -- The one the Urd server gave it: its name may change.
    ADD COLUMN id text COLLATE "C" UNIQUE,
    ADD COLUMN public boolean NOT NULL DEFAULT true,
    ADD COLUMN description text NOT NULL DEFAULT '',
    ADD COLUMN made timestamptz,
    -- When it was put in the trash, and when the Urd server deletes it for good.
    ADD COLUMN deleted timestamptz,
    ADD COLUMN purged timestamptz,
    ADD CHECK ((id IS NULL) = (made IS NULL)),
    ADD CHECK ((deleted IS NULL) = (purged IS NULL)),
    ADD CHECK (id IS NOT NULL OR (public AND deleted IS NULL));

-- The names repositories had. Each leads to one, until another takes it.
CREATE TABLE old_names (
    name text COLLATE "C" PRIMARY KEY,
    repository text COLLATE "C" NOT NULL REFERENCES repositories (id) ON DELETE CASCADE
);
CREATE INDEX old_names_repository ON old_names (repository);

-- What the forge told the Urd server each account may do in each repository it made.
CREATE TABLE given_rights (
    repository text COLLATE "C" NOT NULL REFERENCES repositories (id) ON DELETE CASCADE,
    account bigint NOT NULL REFERENCES accounts,
    -- Whether it writes, and not only reads.
    writes boolean NOT NULL,
    PRIMARY KEY (repository, account)
);

-- What each account should be able to do there: a person writes in theirs; who runs an
-- organization writes in its repositories, and its members read them.
CREATE VIEW due_rights AS
    SELECT r.id AS repository, a.id AS account, true AS writes
    FROM repositories r JOIN accounts a ON a.name = r.owner
    WHERE r.id IS NOT NULL AND a.disabled IS NULL
    UNION ALL
    SELECT r.id, a.id, m.owner
    FROM repositories r JOIN members m ON m.organization = r.owner JOIN accounts a ON a.id = m.account
    WHERE r.id IS NOT NULL AND a.disabled IS NULL;
