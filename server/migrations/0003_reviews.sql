-- Reviews: a workspace whose owner asks others to read it, and each head it had since.

-- The last number given in each repository.
CREATE TABLE review_numbers (
    repository text COLLATE "C" PRIMARY KEY,
    last integer NOT NULL
);

CREATE TABLE reviews (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    repository text COLLATE "C" NOT NULL,
    number integer NOT NULL,
    author bigint NOT NULL REFERENCES accounts,
    workspace text COLLATE "C" NOT NULL,
    onto text COLLATE "C" NOT NULL,
    title text NOT NULL,
    message text NOT NULL DEFAULT '',
    state text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'landed', 'closed')),
    made timestamptz NOT NULL DEFAULT now(),
    ended timestamptz,
    ended_by bigint REFERENCES accounts,
    -- The version of the workspace, by the Urd server, up to which its moves are read.
    seen bigint NOT NULL,
    UNIQUE (repository, number),
    CHECK ((state = 'open') = (ended IS NULL))
);
CREATE UNIQUE INDEX reviews_one_open ON reviews (repository, workspace, onto) WHERE state = 'open';
CREATE INDEX reviews_listed ON reviews (repository, state, number DESC);

CREATE TABLE review_versions (
    review bigint NOT NULL REFERENCES reviews,
    number integer NOT NULL,
    workspace_version bigint NOT NULL,
    head bytea NOT NULL CHECK (octet_length(head) = 32),
    base bytea NOT NULL CHECK (octet_length(base) = 32),
    made timestamptz NOT NULL,
    PRIMARY KEY (review, number),
    UNIQUE (review, workspace_version)
);
