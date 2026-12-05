# UX audit sweep

Generated 2026-12-05T05:45:02.644Z

Scope: frontend/apps + frontend/packages/ui (.tsx). Checks: native popups (alert/confirm/prompt), native validation (reportValidity/checkValidity), bare <dialog> without branded chrome, unstyled <select>, server-page submit buttons without a pending-state component.

| Status | Kind | Location | Detail |
| --- | --- | --- | --- |
| INFO | unstyled-select | frontend/apps/admin/app/(protected)/live/studio.tsx:584 | `<select value={cameraId ?? ""} onChange={(e) => { const id = e.target.value \|\| null; setCameraId(id); void switchDevice({ cameraId: id }); }` |
| INFO | unstyled-select | frontend/apps/admin/app/(protected)/live/studio.tsx:590 | `<select value={micId ?? ""} onChange={(e) => { const id = e.target.value \|\| null; setMicId(id); void switchDevice({ micId: id }); }} disable` |
| INFO | unstyled-select | frontend/apps/admin/app/(protected)/live/studio.tsx:596 | `<select` |
| INFO | unstyled-select | frontend/apps/main/components/business/directory-controls.tsx:40 | `<select id={`${id}-area`} name="area" defaultValue={query.area}>` |
| INFO | unstyled-select | frontend/apps/main/components/business/directory-controls.tsx:77 | `<select id={`${id}-sort`} name="sort" defaultValue={query.sort} onChange={(event) => {` |
| INFO | unstyled-select | frontend/apps/main/components/support-ticket-form.tsx:49 | `<select id={`${id}-category`} name="category" required defaultValue="general">` |
