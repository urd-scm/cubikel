-- The accounts of the forge, their sessions, and the links that choose a password.

-- What the admins set for the whole forge: one row.
CREATE TABLE settings (
    only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
    sign_up text NOT NULL CHECK (sign_up IN ('anyone', 'admins'))
);
INSERT INTO settings (sign_up) VALUES ('anyone');

CREATE TABLE accounts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- What Urd knows the person by. It never changes and is never given again, so an account is
    -- disabled, not deleted. Compared by its bytes, as Urd does.
    name text COLLATE "C" NOT NULL UNIQUE,
    display_name text NOT NULL DEFAULT '',
    admin boolean NOT NULL DEFAULT false,
    -- Absent until it is chosen.
    password_hash text,
    made timestamptz NOT NULL DEFAULT now(),
    disabled timestamptz
);

CREATE TABLE sessions (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- SHA-256 of the token: who reads this table can't sign in with it.
    token_hash bytea NOT NULL UNIQUE,
    account bigint NOT NULL REFERENCES accounts,
    agent text NOT NULL,
    made timestamptz NOT NULL DEFAULT now(),
    used timestamptz NOT NULL DEFAULT now(),
    expires timestamptz NOT NULL
);
CREATE INDEX sessions_account ON sessions (account);
CREATE INDEX sessions_expires ON sessions (expires);

CREATE TABLE password_links (
    token_hash bytea PRIMARY KEY,
    account bigint NOT NULL REFERENCES accounts,
    expires timestamptz NOT NULL
);
CREATE INDEX password_links_account ON password_links (account);

-- What is limited: wrong passwords and new accounts, counted by a key such as an address.
CREATE TABLE tries (
    key text NOT NULL,
    at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tries_key ON tries (key, at);
CREATE INDEX tries_at ON tries (at);

-- What was done to accounts, and by whom, never changed or deleted.
CREATE TABLE account_log (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    at timestamptz NOT NULL DEFAULT now(),
    -- Absent for what was done on the machine itself.
    by bigint REFERENCES accounts,
    -- Absent for what isn't about one account.
    account bigint REFERENCES accounts,
    what text NOT NULL
);
