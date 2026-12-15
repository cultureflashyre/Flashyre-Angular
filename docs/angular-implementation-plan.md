# Flashyre Angular on the new backend: Implementation Plan

> **For agentic workers:** use superpowers:executing-plans or subagent-driven-development, task by task. Steps use checkboxes.

**Goal:** make the existing Angular app work against the new (v2) backend on the dev site, and add the new privacy screens.

**Architecture:** keep every old URL contract. Where the new backend lacks an old address, add it to the backend as an alias; do not rewrite screens. Angular changes are limited to new legal features and real behaviour differences.

**Tech stack:** Angular 18.1 (standalone components, reactive forms), TypeScript 5.5, Karma/Jasmine, Django 4.2 + DRF.

**Spec:** `django/flashyre-django/docs/frontend-change-list.md` (items 1 to 21) and `docs/api-changes/phase1.md` to `phase7.md`.

## Global constraints
- Old URL contracts stay unchanged unless the change list says otherwise.
- Role wording in text people read: "Recruiter", or "a Recruiter account with elevated access". File names and `role` values in code stay as they are.
- Work stays local and uncommitted. No push, no Firebase deploy. Do not touch `firebase*.json`, `package*.json` or `src/environments/*` without saying so.
- Canonical new paths answer 422 for validation; old aliases still answer 400. Code must accept both.
- Error body on the new backend: `{"error": {"code", "message", "details", "request_id"}}`. The old backend sends `{"error": "text"}`. Both must work.

## 0. Read this first: the size of the gap

I matched the app's HTTP calls against the new backend's route table. **Of 242 calls found, 49 are served, 6 hit an address that refuses the method, and 187 have no address at all.** 13 more calls build their address at run time and were not checked. Method: static reading of the source, so treat counts as close, not exact. Some calls may be in screens nobody uses any more.

So most of the work before the dev site can switch is **backend** work. The change list (items 1 to 21) covers behaviour only and undercounts this.

| Area (screens) | Missing on the new backend | Recommendation |
|---|---|---|
| Sign-in, sign-up, Google, OTP reset, CAPTCHA, token refresh (login, signup pages, `jwt.interceptor`) | all | Backend: build, same contract (section 1). Blocks everything. |
| Candidate: profile, preferences, certifications, education, employment sync, job list and detail, apply, revoke, save, dislike, match scores | all | Backend aliases |
| Recruiter: candidate intake, notes, verify, create/edit/delete, reparse, signed file links | all | Backend aliases (Angular rewrite to `api/people/` is the alternative, about 10+ days) |
| Recruiter: bulk import (28 calls) | all | Backend aliases, or move to `api/imports/` and drop the approval-report screens. Dev decides. |
| Job posting wizard (`job-post/`, `api/admin/job-post/…`, `api/interview/…`, uploads) | all | First check which wizard is still used; alias only that one |
| Elevated-access screens: analytics, exports, user management, platform settings, QA lab, job-match scores | all | Dev decides which are needed at launch. Recommend: drop QA lab; analytics after launch. |
| `admin.service` (`candidates/…`, `jd/…`, `report/download`) | all | Likely unused screens. Confirm, then leave out. |
| Method refused | `PUT api/clients/{id}/`, `PATCH api/ats/pipeline/{id}/update_stage/`, create/edit/delete on `api/candidates/` | Backend: accept the old method |

Also missing in the new backend: cross-site permission (CORS) for the Firebase site, and e-mail sending settings.

### Decisions for Dev
1. **Aliases or rewrite?** Recommend aliases (keeps your old URL rule, far less Angular work).
2. **Which screens are dead?** Confirm for the job wizard variants, `admin-page1` screens, QA lab, bulk-import reports.
3. **Error handling:** recommend a small `apiErrorMessage()` helper (Task 1) instead of registering the unused `ApiErrorInterceptor` class. Reason: registering it changes the error type that 30+ places read, and the token-refresh code checks that type. If you still want it registered, it must be listed before `jwtInterceptor`, as a function.
4. **Fix a test that is already broken?** `ng test` does not compile today (`job-matching-score.component.spec.ts:68`). Nothing can be tested until it is fixed (Task 0).

## 1. Sign-in gap

The new backend has the account rules (password check, lock and CAPTCHA counters, codes, access grants) but no addresses for them.

**The dev copy has only 5 user accounts, all Recruiter accounts with elevated access.** It has no candidate, ordinary Recruiter or client logins. Loading those accounts is a backend prerequisite; the candidate and client end-to-end flows cannot run until then. The 5 accounts have an active grant, and their passwords are stored in a format the new backend accepts (`pbkdf2_sha256`, checked on the dev copy).

**Old sessions.** The new backend checks tokens with the same secret as the old one (`DJANGO_SECRET_KEY`). Old tokens carry a text id such as `CND…`, while the new user table uses numbers, so from reading the code an old token cannot become another person; it is likely to cause a server error instead of "please sign in" (not tested). Required: the new backend uses its own signing key (or an issuer claim) and answers 401 to old tokens and refresh cookies.

Needed, with the old contract:

| Address | Request | Answer the app reads |
|---|---|---|
| `POST api/auth/login/` | `email, password, captcha_id, captcha_answer` (Turnstile) | `access, refresh, user_id, role, is_superuser, first_name, last_name, message`; sets the refresh cookie |
| `POST api/token/refresh/` | refresh cookie, or `{refresh}` | `access, refresh?` |
| `POST api/auth/signup/`, `GET api/auth/check-email/`, `check-phone/` | signup fields; `?email=`, `?phone=` | as login; `{exists}` |
| `POST api/auth/google/check/`, `google/complete/` | `idToken, selectedUserType`; profile fields | as today |
| `POST api/login-forgot-password/`, `verify-otp/`, `login-reset-password/` | as today (needs e-mail sending) | as today |
| `GET api/captcha/generate/`, `POST api/captcha/verify/` | check whether still used | as today |
| Logout | none today (browser only) | add `POST api/auth/logout/` that cancels the refresh token. Optional. |

Rules: `role` keeps the old values; `is_superuser` true means elevated access; sign-in needs an active access grant; candidate sign-up needs age confirmation and legal acceptance; failed-login answers stay 401 with a readable message; DPoP stays "permissive". CORS must copy the old settings exactly: allowed origins, credentials on, the extra headers (`DPoP`, `X-Device-ID`) and exposed retry headers.

Angular changes if the contract is kept: **none in `corporate-auth.service.ts`, `auth.guard.ts`, `jwt.interceptor.ts`**, except: (a) signup pages send the age and terms checkboxes (Task 5); (b) a browser that holds an old session must be sent to login once, not loop on refresh (Task 6).

A separate fault found on the way: `services/job.service.ts:189` builds `api/jobs/api/revoke-application/` (the base already ends in `api/jobs/`). It is broken today; not part of this work unless Dev wants it.

## 2. Inventory: modify

| File (under `src/app/`) | Change | Item | Effort | Task |
|---|---|---|---|---|
| `pages/job-matching-score/job-matching-score.component.spec.ts` | stale mock shape | — | S | 0 |
| `pages/public-apply/public-apply.component.{ts,html,spec.ts}` | two checkboxes, policy links, send `age_confirmed` / `terms_accepted`, error messages, fresh token after failure | 1, 2 | S | 2, 3 |
| `services/collection-form.service.ts` | `privacy_policy_url?`, `terms_url?` | 1 | S | 2 |
| `components/intake-drawer/intake-drawer.component.ts` (+spec) | wait 5 minutes (100 x 3 s) | 3 | S | 4 |
| `components/signup-{admin,candidate1,corporate1}/` | read new error shape, 400 or 422 | 4 | S | 5 |
| `interceptors/jwt.interceptor.ts` (line 195), `services/corporate-auth.service.ts` (104), `pages/coding-assessment/` (167, 218), `pages/recruiter-workflow-candidate/` (2232) | 400 or 422; message helper | 4 | S | 5 |
| about 30 files that read `err.error?.error` / `.message` / `.detail` (bulk import 10 places first) | use `apiErrorMessage()` | 4 | M | 5 |
| `components/log-in-page/`, `signup-*`, `candidate-job-details/`, `candidate-job-for-you-card/`, `person-notes/` | ids are 32-character text (no number conversion found) | 5 | S | 6 |
| `app.routes.ts` | three privacy routes | 6 | S | 7 |
| `pages/profile-overview-page/`, `components/footer8/`, `components/landing-page-footer/` | privacy section and policy link | 7 | M | 8 |
| `components/person-detail-card/` (+ its service) | "Send privacy notice"; hide edit for non-owner; document download links | 8, 15, 20 | S | 9 |
| `pages/recruiter-workflow-ats/`, `services/ats-workflow.service.ts`, `ats-pipeline-event.service.ts`, `recruiter-workflow-candidate.service.ts` | stage names (old pages use `Submission`; confirm the alias returns the same words), 409 `PLACEMENT_COOLDOWN`, null dates | 10, 11 | S | 10 |
| `pages/job-post-list/`, `pages/create-job*/`, `pages/recruiter-workflow-requirement/` | show `job_code`; Active needs a skill and a location; skills from the list; Hired reads as Closed | 12, 13 | M | 11 |
| `pages/recruiter-workflow-client/`, `pages/recruiter-workflow-requirement/` | client logins read-only | 14 | M | 12 |
| `services/trial-assessment.service.ts`, `assessment.service.ts`, assessment pages, `pages/coding-assessment/` | server clock, coding hidden, recording off | 17, 18, 19 | M | 13 |
| services calling canonical lists | read `results` and `next` | 16 | — | only if decision 1 is "rewrite" |
| bulk import and candidate write paths | move to `api/people/`, `api/imports/` | 21 | L | only if decision 1 is "rewrite" |

## 3. Inventory: create

| New piece | Route / place | Calls | States | Who | Task |
|---|---|---|---|---|---|
| `shared/api-error-message.ts` | helper | — | — | all | 1 |
| `services/privacy.service.ts` | — | `api/privacy/public/*`, `my-requests/`, `people/{id}/notice/` | — | — | 7 |
| `pages/privacy-link/` (one component, three modes) | `/privacy/verify`, `/privacy/notice/accept`, `/privacy/notice/decline`; public, no guard, no navbar | `POST {token}` | ready (confirm button), working, done, link not valid, try again | anyone with the e-mail link | 7 |
| `components/my-privacy-requests/` | inside profile overview | `GET/POST api/privacy/my-requests/`, download `api/documents/{id}/download/` | loading, empty, list with status and deadline, error | candidate | 8 |
| button on person card | existing card | `POST api/privacy/people/{id}/notice/` | sending, sent, `ALREADY_CONSENTED`, `NOTICE_RECENT`, `NO_NOTICE_PUBLISHED`, `NO_EMAIL` | Recruiter | 9 |
| privacy request and breach screens | new page and route | `api/privacy/requests/`, `breaches/` | list, filters, actions | Recruiter with elevated access | after launch |

Client portal: no new pages; the existing requirement and client pages are reused. Reassignment screens: not in the change list; after launch. Sign-in and reset screens: the existing ones are reused.

## 4. Types and models
`src/app/api-types/` and `docs/api-types.md` already exist but are untracked. Do not regenerate them now: the screens use the old shapes served by aliases. Add types only for the new privacy calls, in `services/privacy.service.ts`. Generate typed clients from the backend schema later, when screens move to canonical paths.

## 5. Order, rollout, risks

Order: Task 0 → 1 → (2, 3, 4, 7 can run in any order) → backend prerequisites (separate plan: CORS, sign-in, aliases) → 5, 6 → 8 to 13.

Rollout on dev: (1) Tasks 2, 3, 4, 7 are safe to deploy against the old backend (checkboxes appear only when the server sends the policy fields; privacy pages are new routes). (2) Backend gains CORS, sign-in and aliases on the test address `v2app`. (3) Build Angular with `apiUrl` set to the test address and run the end-to-end list locally. (4) Move backend traffic, then deploy Firebase, both only on Dev's go. Rollback: move traffic back to `flashyre-api-00001-vwb`; redeploy the previous Firebase release.

Risks: the missing addresses (section 0); a push to a `flashyre_*` branch redeploys the old backend with all traffic; the privacy links on the dev copy are placeholders; e-mail cannot be sent yet, so privacy e-mails and password reset cannot be tried end to end.

**Definition of done (every task):** new tests seen failing, then passing; `npx ng test --watch=false --browsers=ChromeHeadless` has no new failure against the Task 0 baseline; `npx ng build` succeeds; a separate reviewer has read the change.

**End-to-end flows:** sign in and silent refresh; public apply with resume; privacy accept and decline links; candidate raises a privacy request; Recruiter adds a person from a resume; moves a candidate through stages; posts a job; client login is read-only.

## Review focus
1. A mail scanner opens a privacy link: nothing is verified, accepted or deleted until a person presses the button (Task 7).
2. A privacy link with no token or a spent token shows "no longer valid", with no request when the token is missing (Task 7).
3. A failed public submit leaves the form usable with a fresh token; typed values and the chosen file stay (Task 3).
4. A browser holding an old session goes to login once, with no refresh loop (Task 6).
5. An error in either shape never shows "[object Object]" (Task 1).

## 6. Tasks

Run one spec file: `npx ng test --watch=false --browsers=ChromeHeadless --include='<path>'`.

### Task 0: Make the test suite compile
**Files:** modify `src/app/pages/job-matching-score/job-matching-score.component.spec.ts:68`.
- [ ] Run the full suite; expected: TS2345 at line 68.
- [ ] Change the mock to the real `JobMatchingResponse` shape: `{requirement_id: 1, requirement_title: 'Developer', client_name: 'Acme', total_candidates: 2, candidates: [...], needs_info_candidates: [], skipped_candidates: []}`. Do not change production code.
- [ ] Run the full suite; record the pass/fail totals as the baseline.

### Task 1: Error message helper
**Files:** create `src/app/shared/api-error-message.ts`, `api-error-message.spec.ts`.
**Produces:** `apiErrorMessage(err: unknown, fallback: string): string`; `apiErrorCode(err: unknown): string | null`; `isValidationStatus(status: number): boolean`.
- [ ] Failing tests:
```ts
const v2 = { status: 422, error: { error: { code: 'VALIDATION_ERROR', message: 'Check the form.', details: {}, request_id: 'req_1' } } };
expect(apiErrorMessage(v2, 'x')).toBe('Check the form.');
expect(apiErrorMessage({ error: { error: 'Old text' } }, 'x')).toBe('Old text');
expect(apiErrorMessage({ error: { detail: 'Not found.' } }, 'x')).toBe('Not found.');
expect(apiErrorMessage({ status: 0, error: new ProgressEvent('error') }, 'x')).toBe('x');
expect(apiErrorCode(v2)).toBe('VALIDATION_ERROR');
expect([400, 422, 401].map(isValidationStatus)).toEqual([true, true, false]);
```
- [ ] Run, expect "cannot find module". Implement. Run, expect pass.

### Task 2: Age and terms checkboxes on the public form
**Files:** modify `pages/public-apply/public-apply.component.{ts,html,spec.ts}`, `services/collection-form.service.ts`.
**Produces:** `PublicFormDetails.privacy_policy_url?: string | null; terms_url?: string | null`; form controls `age_confirmed`, `terms_accepted`.
- [ ] Failing tests: when details carry both URLs, both controls exist with `Validators.requiredTrue`, the form is invalid until ticked, and the sent `FormData` has `age_confirmed=true` and `terms_accepted=true`; when details have no `privacy_policy_url` key at all (old backend), neither control exists and nothing extra is sent; when the key is present but null (new backend), both controls show, without links, and are still required (the new backend always requires them).
- [ ] Copy: "I am 18 years or older." and "I have read the Privacy Policy and Terms and Conditions." with both names linked (`target="_blank" rel="noopener"`).
- [ ] Implement with `addControl` next to the existing optional controls. Run the spec, expect pass.

### Task 3: Submit errors and a fresh token
**Files:** modify `pages/public-apply/public-apply.component.{ts,spec.ts}`. **Consumes:** Task 1.
- [ ] Failing tests: a 422 with `BOT_CHECK_FAILED` shows its message; after any failed submit `getPublicFormDetails` is called once more, `formDetails.form_token` is the new one, typed values and `selectedFile` are unchanged, `isSubmitting` is false.
- [ ] Add `private refreshToken(): void` (replaces only `form_token`, restarts the load timer); use `apiErrorMessage` for load and submit errors. The file stays in field `resume`. Run, expect pass.

### Task 4: Five-minute resume reading wait
**Files:** modify `components/intake-drawer/intake-drawer.component.ts`, its spec.
- [ ] Failing test (`fakeAsync`): status stays `PROCESSING`; after `tick(75_000)` still parsing; after `tick(300_000)` the message is "Parsing took too long, you can still save the file."
- [ ] Set `POLL_MAX_ATTEMPTS = 100`, update the comment. The old-style status address does not send `poll_after_s`, `timeout_s` or `can_retry`, so these are deferred.
- [ ] The drawer already has a reading indicator and a retry button (`app-resume-status-line`). Add a spec that the indicator still shows after 75 s and that retry appears after a failure. Run both drawer specs, expect pass.

### Task 5: New error shape across screens
**Files:** the 400 sites and `err.error?.…` readers in section 2. **Consumes:** Task 1.
- [ ] One failing spec per changed behaviour: signup field errors under `details.email` / `details.phone_number` on 422 and under `error.email` / `error.phone_number` on 400 both mark the field; `jwt.interceptor` retry rule treats 422 like 400.
- [ ] Replace readers with `apiErrorMessage(err, <existing fallback text>)`, one folder per run, running that folder's specs each time.
- [ ] Signup pages also send `age_confirmed` and `terms_accepted` (same copy as Task 2), once the backend sign-up address expects them.

### Task 6: Old sessions and text ids
**Files:** modify `interceptors/jwt.interceptor.ts`; spec beside it.
- [ ] Failing test: a 401 on `api/token/refresh/` clears local storage and navigates to `/login` once, with no second refresh call. If it already passes, record that and change nothing.
- [ ] Search again for `Number(`, `parseInt(`, `+id` on `user_id` and candidate ids; none found now.

### Task 7: Privacy link pages
**Files:** create `services/privacy.service.ts` (+spec), `pages/privacy-link/privacy-link.component.{ts,html,css,spec.ts}`; modify `app.routes.ts`.
**Produces:** `PrivacyService.verify(token)`, `acceptNotice(token)`, `declineNotice(token)`, each `Observable<{ok: boolean}>`; route data `mode: 'verify' | 'accept' | 'decline'`.
- [ ] Failing tests: each service method POSTs `{token}` to `api/privacy/public/verify/`, `.../notice/accept/`, `.../notice/decline/`; `verify`, `accept` and `decline` all make **no** call until their button is clicked (opening the verify link must not verify anything, because it confirms that a request is really from that mailbox); missing token shows "This link is no longer valid." with no call; `TOKEN_INVALID` shows the same; a network error shows "Something went wrong. Please try again." with a retry button; decline page text contains "your data will be deleted".
- [ ] Add three `loadComponent` routes before `**`, no `canActivate`; make sure the navbar is hidden and the JWT interceptor does not redirect to login on these paths. Run specs, expect pass.

### Task 8: Candidate privacy requests
**Files:** create `components/my-privacy-requests/`; add to `pages/profile-overview-page/`; extend `PrivacyService`; footer links.
- [ ] Before coding, read the request and answer fields in `api/shared/privacy/` and write them as types.
- [ ] Failing tests: empty list text "You have no privacy requests yet."; a request shows type, status and due date; submitting posts the chosen type and reloads; errors use `apiErrorMessage`.

### Task 9: Person card: send notice, ownership, downloads
**Files:** modify `components/person-detail-card/person-detail-card.component.ts` and spec.
- [ ] Failing tests: button posts to `api/privacy/people/{id}/notice/`; each of the four refusal codes shows the server message; a 403 `NOT_OWNER` shows the message and keeps the card read-only; resume link is fetched on click and not cached.

### Task 10: Stage names and placement rule
**Files:** `pages/recruiter-workflow-ats/recruiter-workflow-ats.component.{ts,html,spec.ts}`, `services/ats-workflow.service.ts`, `services/ats-pipeline-event.service.ts`, `services/recruiter-workflow-candidate.service.ts`.
- [ ] Confirm the words the alias returns against `ats-workflow.service.ts`; add a spec for the stage list; show the 409 `PLACEMENT_COOLDOWN` message; templates tolerate a null `interview_date`.

### Task 11: Job code and status rules
**Files:** `pages/job-post-list/`, `pages/create-job*/`, `pages/recruiter-workflow-requirement/` (component `.ts`, `.html`, `.spec.ts` in each).
- [ ] Specs: list and detail show `job_code`; saving as Active without a skill or location shows the `status` field message; skills are picked from `api/v1/skills/`; `Closed` displays for hired jobs.

### Task 12: Client logins read-only
**Files:** `pages/recruiter-workflow-client/`, `pages/recruiter-workflow-requirement/` (component `.ts`, `.html`, `.spec.ts`).
- [ ] Specs: with `userType = 'client'` no edit or delete button renders on the requirement and client pages; a 403 shows its message.

### Task 13: Assessments
**Files:** `services/trial-assessment.service.ts`, `services/assessment.service.ts`, `pages/candidate-assessment/`, `pages/assessment-taken-page*/`, `pages/coding-assessment/`.
- [ ] Specs: countdown comes from the server start time; coding entry hidden when the server says not available; camera not started when recording is off.

## Not in this plan
- Tasks 10 to 13 are an outline; they get step-level detail once the backend addresses they depend on exist.
- **Backend prerequisites** (CORS, sign-in, loading user accounts, own signing key, aliases, e-mail settings) need their own plan once decisions 1 and 2 are made.
- Privacy request and breach screens (item 9): after launch.

## What I have not verified
Which of the missing calls the old backend still serves (that check did not finish in time); the request and answer fields of the privacy request calls; whether each screen in section 0 is still reachable from the menus; no screen was run in a browser against the new backend.
