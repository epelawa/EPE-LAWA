# Backend

The staff-access foundation consists of `packages/auth` and a Supabase migration under `supabase/migrations`. Migration `20261102133703` has been applied to the owner-confirmed production project. It created no staff accounts or grants. RLS, privileges, policies and empty tables were inspected on the project; end-to-end provider security testing remains outstanding, and automated behavioural tests use ephemeral simulated Postgres.

The staff/admin workspace exists in `frontend/apps/admin` and is re-exported under `/admin` on the website. Its current capabilities, provider configuration and rollout gates are tracked in [the consolidated master plan](../docs/00-master-plan.md) and [remaining-work checklist](../docs/platform-upgrade/REMAINING_WORK.md). The earlier statement that admin is unavailable is historical. Do not add seed scripts, demo records or credentials, and do not apply a migration without the required review and approval.
