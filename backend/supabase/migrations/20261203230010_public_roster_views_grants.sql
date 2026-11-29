-- EPE LAWA — make the public broadcasters and jobs views actually readable.
--
-- 20261203220000_broadcasters_and_careers.sql created the public views with
-- security_invoker = true, so the read privilege on the underlying tables is
-- checked against the calling role. The same migration revoked every table
-- privilege from anon, which makes the public /broadcasters and /careers pages
-- fail with "permission denied for table" no matter that the view itself is
-- granted. The row-level policies already confine what anon may see (only
-- published broadcasters, only open postings), so the table grants only hand
-- back the rows those policies allow. job_applications stays fully locked.

grant select on public.broadcasters to anon, authenticated;
grant select on public.job_postings to anon, authenticated;
