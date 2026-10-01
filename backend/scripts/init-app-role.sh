#!/bin/sh
# The API connects as curinga_app: it owns the curinga database (so migrations can create
# tables) but is not a superuser. Runs once, on an empty volume, before the API starts.
set -eu
: "${APP_DB_PASSWORD:?APP_DB_PASSWORD must be set}"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  --set=app_password="$APP_DB_PASSWORD" <<'SQL'
CREATE ROLE curinga_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'app_password';
ALTER DATABASE curinga OWNER TO curinga_app;
SQL
