# Auth policy SQL regression

Run after migration 20261206000500 on a disposable or local Auth database. Roll back all
synthetic fixtures. Check restricted API execution, session ownership/expiry/revocation,
unapproved pending addresses and confirmation blocked after the destination domain is disabled.
The existing domain-school suite covers the underlying school and exact-domain override rules.
