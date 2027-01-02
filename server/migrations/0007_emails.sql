-- The address of each person. Accounts made before this, or on the forge's own machine, have
-- none until their person gives one.
ALTER TABLE accounts ADD COLUMN email text;
-- One account for each, however its letters are written.
CREATE UNIQUE INDEX accounts_email ON accounts (lower(email));

-- A person is shown with their name until they choose another.
UPDATE accounts SET display_name = name WHERE display_name = '';
