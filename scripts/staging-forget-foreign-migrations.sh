#!/usr/bin/env bash
# Staging runs ahead of this branch when other open PRs applied their migrations there.
# `supabase db push` then refuses ("Remote migration versions not found in local migrations
# directory"). Forget those versions in staging's migration history only (like
# `supabase migration repair --status reverted`); their tables and policies stay, and
# because every migration is idempotent, the other PR's next run applies them again.
# Never used for production.
set -euo pipefail
: "${STAGING_DB_URL:?STAGING_DB_URL is not set}"

local_versions=$(ls supabase/migrations/*.sql | xargs -n1 basename | cut -d_ -f1 | sed "s/.*/'&'/" | paste -sd, -)
psql "$STAGING_DB_URL" -v ON_ERROR_STOP=1 -q -At -c \
  "WITH gone AS (DELETE FROM supabase_migrations.schema_migrations WHERE version NOT IN (${local_versions}) RETURNING version)
   SELECT 'Forgot on staging (not on this branch): ' || coalesce(string_agg(version, ', ' ORDER BY version), 'nothing') FROM gone;"
