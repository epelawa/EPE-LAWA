# Migration ledger reconciliation — repo files vs the live `supabase_migrations` ledger

Historical audit written 2026-11-26 after a full live audit (`PROJECT_CLOSEOUT_AUDIT.md`, item E2).
Updated 2027-01-02 with read-only production metadata; the historical matching
counts below are not a current repo-head attestation.

## The counts, and why they differ

| Measure | Value at the 2027-01-02 read-only audit |
|---|---|
| Rows in the live ledger (`supabase_migrations.schema_migrations`) | **251** |
| Migration files in `backend/supabase/migrations/*.sql` | **235** |
| Newest ledger row | `20270205093000` |
| Newest repo file | `20270209090000_staff_queue_receipts.sql` |
| Head status | **Not in sync** |

The 2026-11-26 audit recorded 224 repo files, 91 matched ledger rows and 160
ledger-only rows. Those historical matching counts were not recomputed in this
update. The live ledger and repo use different version/name conventions, so exact
per-file reconciliation remains required.

The historical 160 extra rows are **history, not missing schema**. They come from the era
before 2026-12-06 when migrations were applied through tooling that stores the SQL
inside the ledger row itself (the connector's `create_migration` and the Supabase
dashboard's `apply_migration` — the two `supabase_*_apply_migration` rows are
dashboard records). From `20261206142821` onward the convention changed to what the
repo uses now: the SQL lives in a repo file and the ops ledger row records the
application with an empty `statements` array (rows with `stmts 0` in the manifest).

Most of the 160 rows have a content twin in the repo under a different version or
name (for example ledger `article_engagement` @ `20261116092827` vs repo file
`20261116120000_article_engagement.sql`; the reconciliations of 14–21 Nov were
re-applied under new names after repairs). The exact per-row comparison was not
run (it needs ~1.2 MB of ledger SQL pulled row by row); the honest statement is:

- **The repo's SQL files are the canonical rebuild source** and are what CI, tests
  and the release flows use. They build the schema that production runs.
- The historical audit states that **the live ledger and R2 backups preserve the
  complete original SQL of all 160 rows**. That row-by-row claim was not re-verified
  in the 2027-01-02 update. Duplicating 1.2 MB of already-applied, partly superseded
  SQL into `migrations/` would risk double-apply confusion in any future replay, so
  the historical decision was to keep the repo files and live ledger as separate records.
- The historical reconciliation states that a **full fresh-DB replay of the repo
  migration directory has never been run end-to-end**; no such replay was performed
  in the 2027-01-02 audit. If a from-scratch rebuild is ever needed, diff the replay
  against the ledger first.

## Verification queries (rerun any time)

```sql
-- ledger rows with no matching repo file (pass the repo basenames as the array)
select version, name, coalesce(array_length(statements,1),0) as stmts
from supabase_migrations.schema_migrations m
where m.name not in (select unnest(array[/* repo basenames */]))
  and (m.version || '_' || m.name) not in (select unnest(array[/* repo basenames */]))
order by m.version;

-- the two heads must always agree
select max(version) from supabase_migrations.schema_migrations;  -- live
-- newest file in backend/supabase/migrations/ on main
```

## Manifest: the 160 ledger-only rows (version · name · statements · bytes)

```
20261102200006 editorial_transitions 14 10734
20261114210042 20261114140000_staff_must_change_password 1 328
20261114210215 20261114142000_admin_user_management_rpcs 1 4874
20261114210241 20261114160000_auth_rate_limiting 1 4820
20261114212152 20261114211800_admin_configurable_role_grants 1 2713
20261114213030 people_schema_reconcile_20261114 1 14096
20261114214548 news_comments_forward_only_20261114 1 18078
20261114233205 newsroom_authoring_live_schema_20261115 1 16825
20261114234749 newsroom_staff_read_rls_20261115 1 2636
20261115001228 forum_moderation_schema_repair_20261115 1 10123
20261115001916 forum_rpc_explicit_anon_acl_20261115 1 592
20261115003058 radio_live_schema_authoring_reconcile_20261115 1 7698
20261115003732 newsroom_reference_settings_20261115 1 4143
20261115101433 news_cover_urls_20261115 1 13114
20261116092827 article_engagement 1 3258
20261116092840 notifications 1 6185
20261116095844 member_saved_articles 1 1475
20261118021656 newsletter_subscriptions_20261118 1 4311
20261118064431 pause_unsafe_newsletter_signup 1 123
20261118070622 newsletter_verified_requests 1 4568
20261118070632 private_enquiries 1 1820
20261118073832 form_rate_limits 1 2021
20261118075058 private_enquiry_staff 1 2732
20261118081756 configurable_staff_roles 1 10406
20261118081830 staff_directory_email_type 1 1033
20261118102514 restore_article_set_breaking 1 1987
20261118104105 member_directory_safe 1 1209
20261118112200 published_news_search 1 1114
20261119222152 form_retention 1 1787
20261120062754 business_directory 1 18545
20261120072400 maintenance_mode 1 2785
20261121034723 20261121150100_enable_btree_gist_for_marketplace 1 42
20261121034742 20261121150200_marketplace_and_payments_reconciliation 1 16173
20261121034755 20261121150300_marketplace_requests_moderation_reconciliation 1 8707
20261121034803 20261121150400_advertising_admin_workflow_reconciliation 1 3231
20261121073030 media_administration 1 3569
20261121073831 20261121160000_editorial_slug_and_version_guards_reconciliation 1 4566
20261121073847 20261121160100_people_lifecycle_rpcs_reconciliation 1 8388
20261121074132 20261121160900_forum_polls_moderation_reconciliation 1 18757
20261121074143 20261121161000_member_admin_messages_reconciliation 1 3617
20261121074231 20261121161100_radio_status_projection_reconciliation 1 5519
20261121074507 20261121161200_member_delete_audit_after_delete 1 1702
20261121074510 20261121161300_staff_must_change_password_source_gap 1 572
20261121085631 primary_administrator_accounts 1 2454
20261121085836 newsroom_article_delete 1 1441
20261121090757 remove_prefilled_covers_part1_rpcs 1 12689
20261121090905 remove_prefilled_covers_part2_column 1 12333
20261121112458 newsroom_delete_version_guard 1 3412
20261121130525 supabase_6f9f_apply_migration 1 3461
20261121134910 site_pages_editable 1 3137
20261121134948 site_pages_capability_catalogue 1 188
20261121135108 site_pages_updated_at_trigger 1 201
20261121173539 form_rate_scope_widen 1 3061
20261121190202 system_backup_capabilities 1 683
20261121190206 site_maintenance_updated_at_trigger 1 516
20261121190815 backup_capability_grants 1 890
20261121204616 supabase_0eec_apply_migration 1 3682
20261121205406 article_correction_report_indexes 1 517
20261121221611 feature_program_tables 1 29413
20261121221823 feature_program_addendum 1 1625
20261121222511 site_poll_results_20261123050000 1 607
20261121230454 feature_program_fk_indexes 1 381
20261122060319 push_subscription_register 1 5022
20261122060428 forum_categories_seed 1 2445
20261122062558 forum_thread_reads 1 3669
20261122100145 staff_content_management 1 13639
20261122101414 owner_authority_restore 1 2132
20261123181002 20261127000000_primary_admin_immutability_part1 1 511
20261123181016 20261127000000_primary_admin_immutability_part2 1 1420
20261123181023 20261127000000_primary_admin_immutability_part3 1 1112
20261123181034 20261127000000_primary_admin_immutability_part4 1 1678
20261123181051 20261127000000_primary_admin_immutability_part5 1 372
20261123181116 20261127000000_primary_admin_immutability_part7 1 141
20261123181120 20261127000000_primary_admin_immutability_part8 1 757
20261123181125 20261127000000_primary_admin_immutability_part9 1 584
20261126192128 guest_web_push_and_radio_schedule 1 7905
20261126193255 push_and_history_index_repair 1 801
20261127102908 create_article_with_hashtags 1 2449
20261127103315 restrict_cron_history_access 1 881
20261127105750 signin_account_throttle 1 5558
20261127111319 signin_throttle_atomic_admission 1 4160
20261127113241 signin_throttle_reservations 1 5925
20261127114841 signin_throttle_window_check 1 2146
20261127115943 signin_throttle_rollover 1 5563
20261127124206 signin_throttle_slots 1 10465
20261127124217 signin_lock_exit_lane 1 3351
20261127124223 human_check_single_use 1 2197
20261127153625 ai_autopilot_admin_logs_guest_engagement 1 43539
20261127161744 ai_job_models 1 3067
20261127165014 ai_run_live_progress 1 1619
20261127172554 storage_desk_and_custom_ai_limits 1 5586
20261127173105 ai_custom_news_times 1 1343
20261127173638 storage_jobs_index_and_trigger 1 303
20261127180620 ai_breaking_news_and_fcm 1 3415
20261127183439 support_tickets_and_ai_job_schedules 1 13050
20261127184033 ai_capability_merge_and_support_models 1 6297
20261127184736 ai_article_reedit 1 3324
20261127210915 epe_only_drafts_providers_admin_chat 1 10959
20261127211307 ai_provider_keys_and_nvidia 1 968
20261127214032 ai_provider_keys_housekeeping 1 327
20261129153230 map_correction_decide_grant_overload 1 533
20261129153244 map_correction_review_queue 1 9520
20261129153248 map_correction_fk_indexes 1 233
20261129153251 map_correction_decide_overload_cleanup 1 425
20261129153303 staff_analytics_engagement 1 3259
20261129153313 staff_analytics_window_cap 1 5903
20261129153319 site_visitor_analytics 1 3274
20261129153335 broadcasters_and_careers 1 13483
20261129153500 staff_analytics_timeseries_alias_fix 1 2022
20261129154853 public_roster_views_grants 1 119
20261129163535 ai_admin_chat_autopilot 1 824
20261129200015 enquiries_into_support_tickets 1 2315
20261130094748 map_assistant_answers 1 2088
20261130192655 auth_email_tokens 1 13457
20261130203358 member_delete_unblock 1 2933
20261201002822 auth_email_queue_tracking 1 15362
20261201060932 remove_human_check 1 115
20261201061500 ai_provider_gateways 1 2118
20261201081515 ai_tick_15_minute_schedule 1 674
20261203192924 mobile_devices 1 4957
20261203192926 forum_reply_insert_restore 1 542
20261203194427 mobile_guest_push 1 2488
20261204040613 trending_articles 1 1400
20261204041500 business_verified_optional 1 7196
20261204052547 maintenance_realtime 1 836
20261204053342 member_auto_username 1 4827
20261204053408 member_handle_suggestion_tone_marks 1 1398
20261204053425 member_handle_suggestion_reserved 1 1492
20261204054026 business_profile_extras 1 1131
20261204060058 email_overview_by_purpose 1 3172
20261204060709 forum_live_broadcast 1 895
20261204074709 live_news 1 6931
20261204074742 live_news_audit 1 1806
20261204082803 live_news_audit_strict 1 1315
20261204110932 live_recordings 1 2091
20261204113230 live_recordings_broadcast_index 1 98
20261205050739 live_camera_replays 1 2642
20261205070525 forum_member_post_delete 1 869
20261205070531 member_blocks 1 1924
20261205072053 member_blocks_limit_existing 1 557
20261205090910 staff_roles_presets_and_danger_zone 1 11479
20261205115404 live_auto_end 1 4252
20261205115811 app_error_reports 1 4342
20261205123520 live_sweep_retry_and_error_purge 1 2268
20261205193506 staff_roles_work_as_described 1 5397
20261205194427 form_rate_scopes_complete 1 3030
20261206055538 member_social_and_forum_upgrade 1 56888
20261206060729 live_news_audit_complete 1 2556
20261206062849 social_wipe_and_fk_indexes 1 4874
20261206065817 social_review_fixes 1 15788
20261206080031 comment_edits_and_own_ids 1 3732
20261206081313 notifications_inbox_and_resubmit 1 15075
20261206083938 ops_usage_alerts_and_restore_drills 1 13132
20261206084025 ops_notify_admins_member_profiles 1 1124
20261206084820 staff_full_admin_password_gate 1 2274
20261206085038 staff_audit_backup 1 1384
20261206091746 staff_read_grants_and_self_heal 1 15945
20261206093022 member_profile_self_heal 1 9954
20261206093759 notifications_kind_single_check 1 468
20261206142821 map_answer_cache_30_days 0 0
```

Rows from `20270115090000` (square_chat_schema) onward that show `stmts 0` in the
live ledger are the **normal modern convention** (SQL in the repo file, ledger row
for the record) and are matched by repo files — they are not part of this manifest.
