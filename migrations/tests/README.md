# Database tests (local only)

Checks the multi-club access rules on a throwaway local Postgres — never on the live database.

```bash
createdb t
psql -d t -f supabase-stub.sql          # fake auth/storage schemas and roles
# run ../schema*.sql in the order from ../apply.sh (lockdown last), then:
psql -d t -f sample-data.sql            # same row counts as the live club
psql -d t -f ../schema-multiclub.sql
psql -d t -f ../schema-secure-team.sql
psql -d t -f multiclub-access-test.sql  # prints PASS / FAIL per rule
psql -d t -f ../schema-open-scores.sql
psql -d t -f open-scores-test.sql
psql -d t -f ../schema-keep-records.sql
psql -d t -f keep-records-test.sql
psql -d t -f ../schema-knockouts.sql
psql -d t -f knockouts-test.sql
psql -d t -f ../schema-no-truncate.sql
psql -d t -f no-visitor-deletes-test.sql
```
