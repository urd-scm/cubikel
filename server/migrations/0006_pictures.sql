-- The pictures people and organizations chose, as the forge drew them again from what was sent.
CREATE TABLE pictures (
    owner text COLLATE "C" NOT NULL REFERENCES names,
    -- The wide one at the top of its page, or the one beside its name.
    banner boolean NOT NULL,
    -- What its address holds: it changes with the picture, which is then kept by browsers.
    id text COLLATE "C" NOT NULL,
    media_type text NOT NULL,
    content bytea NOT NULL,
    PRIMARY KEY (owner, banner)
);
CREATE INDEX pictures_id ON pictures (id);
