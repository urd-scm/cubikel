-- Who can own a repository: people and organizations, which share one set of names.

-- Every name given, to an account or an organization. None is ever given again.
CREATE TABLE names (
    name text COLLATE "C" PRIMARY KEY
);
INSERT INTO names (name) SELECT name FROM accounts;
ALTER TABLE accounts ADD FOREIGN KEY (name) REFERENCES names;
ALTER TABLE accounts ADD COLUMN about text NOT NULL DEFAULT '';

CREATE TABLE organizations (
    name text COLLATE "C" PRIMARY KEY REFERENCES names,
    display_name text NOT NULL DEFAULT '',
    about text NOT NULL DEFAULT '',
    made timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE members (
    organization text COLLATE "C" NOT NULL REFERENCES organizations,
    account bigint NOT NULL REFERENCES accounts,
    -- Whether they run the organization, and not only belong to it.
    owner boolean NOT NULL,
    PRIMARY KEY (organization, account)
);
CREATE INDEX members_account ON members (account);

-- The repositories that have an owner, by their names on the Urd server.
CREATE TABLE repositories (
    name text COLLATE "C" PRIMARY KEY,
    owner text COLLATE "C" NOT NULL REFERENCES names
);
CREATE INDEX repositories_owner ON repositories (owner, name);

-- The organization or the repository something was done to.
ALTER TABLE account_log ADD COLUMN subject text;
