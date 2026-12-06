# Frontend integration notes

## Dependencies

`react-router-dom` and `lucide-react` were absent from `apps/web/package.json` at implementation time. They were installed only in a temporary directory for local typecheck/build verification. The repository manifests and lockfiles were intentionally left unchanged as requested. A deployment workspace must install these packages into the web app before building.

## API contracts and known gaps

The frontend uses the existing REST routes `/api/team/login`, `/api/team/me`, `/api/team/start-stage`, `/api/team/submit-puzzle`, `/api/team/submit-code`, `/api/team/logout`, `/api/admin/login`, `/api/admin/session`, `/api/admin/dashboard`, `/api/admin/stage-control`, `/api/admin/allocate`, `/api/admin/reset-device`, `/api/admin/setup/puzzles`, `/api/admin/setup/locations`, `/api/admin/disable-location`, and `/api/admin/export-csv`.

The current API has no registration endpoint or public event-config endpoint. The registration screen therefore calls the assumed `POST /api/team/register`, and the landing screen reads assumed `GET /api/event/config`; registration remains hidden unless that endpoint reports it open. The current admin login handler validates only a password and ignores the submitted account name. The frontend submits the account field, but server-side account-name enforcement requires an API change.

The API dashboard response currently omits EventConfig controls for single-device lock and registration, event reset, and participant stage-by-stage result snapshots. The frontend does not fabricate those values. Sketch file selection is present, but image upload requires a backend multipart endpoint; current puzzle/location JSON setup routes are used for record creation. The directions cache stores only server-revealed participant navigation data in local storage.

Set `VITE_API_URL` to the API origin for a cross-origin deployment. Admin/team requests use credentialed fetch so the API's HttpOnly session cookies can be sent.
