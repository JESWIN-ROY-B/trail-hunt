# Trail Hunt launch checklist

- [ ] Point the public app at the approved custom HTTPS domain.
- [ ] Configure `VITE_API_URL`, `CLIENT_ORIGIN`, database connection, and a strong `JWT_SECRET` in the deployment environment.
- [ ] Verify the custom `/favicon.svg` is served and shown in browser tabs.
- [ ] Confirm the live Privacy Policy and Terms and Conditions routes are available at `/privacy` and `/terms`.
- [ ] Inspect the built HTML and DOM for unwanted builder attribution or AI tags.
- [ ] Validate the public app against the deployed API, including participant login, registration availability, admin session guard, stage actions, and logout.
- [ ] Confirm HTTPS cookies, mobile offline behavior, image sketch hosting, and CSV download with the API operator.
