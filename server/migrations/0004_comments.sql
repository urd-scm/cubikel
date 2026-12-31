-- Comments: threads of what people say of a review, or of a line of it.

CREATE TABLE threads (
    review bigint NOT NULL REFERENCES reviews,
    -- The number of its first comment.
    number integer NOT NULL,
    -- The line it is on, at one version of the review; all absent for the review as a whole.
    version integer,
    path text COLLATE "C",
    -- Whether the line is of the file as it was before the review's work.
    before boolean,
    line integer CHECK (line > 0),
    -- The text of the line, cut if it is long: it says what the thread is on once it is gone.
    quote text,
    resolved timestamptz,
    resolved_by bigint REFERENCES accounts,
    PRIMARY KEY (review, number),
    FOREIGN KEY (review, version) REFERENCES review_versions,
    CHECK (num_nonnulls(version, path, before, line, quote) IN (0, 5)),
    CHECK ((resolved IS NULL) = (resolved_by IS NULL))
);

CREATE TABLE comments (
    review bigint NOT NULL,
    -- From 1, over all the threads of the review.
    number integer NOT NULL,
    thread integer NOT NULL,
    author bigint NOT NULL REFERENCES accounts,
    text text NOT NULL,
    made timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (review, number),
    FOREIGN KEY (review, thread) REFERENCES threads
);
