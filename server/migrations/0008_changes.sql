-- What changes in a repository is announced on a channel, by the name of the repository, when
-- the transaction that changes it is kept.
CREATE FUNCTION announce() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('forge_changed', NEW.repository);
    RETURN NULL;
END $$;

CREATE FUNCTION announce_of_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('forge_changed', repository) FROM reviews WHERE id = NEW.review;
    RETURN NULL;
END $$;

CREATE FUNCTION announce_repository() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('forge_changed', NEW.name);
    RETURN NULL;
END $$;

CREATE TRIGGER changed AFTER INSERT OR UPDATE ON reviews
    FOR EACH ROW EXECUTE FUNCTION announce();
CREATE TRIGGER changed AFTER INSERT OR UPDATE ON review_versions
    FOR EACH ROW EXECUTE FUNCTION announce_of_review();
CREATE TRIGGER changed AFTER INSERT OR UPDATE ON threads
    FOR EACH ROW EXECUTE FUNCTION announce_of_review();
CREATE TRIGGER changed AFTER INSERT OR UPDATE ON comments
    FOR EACH ROW EXECUTE FUNCTION announce_of_review();
CREATE TRIGGER changed AFTER UPDATE ON repositories
    FOR EACH ROW EXECUTE FUNCTION announce_repository();
