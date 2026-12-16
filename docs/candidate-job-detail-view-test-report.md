# Test report: candidate-job-detail-view (15 Dec 2026, third run)

## What was tested
- Local Angular (`localhost:4200`) against the local Django, which is now the **v2 backend** (`settings.v2`, database `flashyre-dev-db1` on the dev instance). Earlier runs used the old backend.
- Code changed again since the last run (page, job cards, details panel, new Save / Not interested routes in `legacy/aliases/candidate_jobs.py`).
- Test account `test@gmail.com`, Chromium (playwright-cli). It already had data I did not create: 1 saved, 1 disliked, 1 applied job. Only 7 jobs are on the recommended list now.
- Apply and Revoke used **stubbed responses**, because real Apply sends e-mail. Save and Not interested were real; I undid only the two jobs I added (saved and disliked lists are back to what they were).

## Fixed or better since the last run
| Item | Result now |
|---|---|
| Save / Not interested had no route on v2 | Both work on v2; page shows **Saved** and **Not interested** tabs; a not-interested card has **Undo**, a saved card has **Remove from saved** (seen, not clicked) |
| Anyone could change another user's saved lists | v2 ignores the id in the address and uses the signed-in user |
| Script injection (XSS) in job description | Still fixed; `img`, `svg`, `iframe`, `javascript:` payloads did nothing |
| Requests on a job click | 0 (was 3 in run 1, 1 in run 2) |
| Requests on page load | 7 (was 10, then 8) |
| Assessment Now, Revoke message, Retry, Apply messages, mobile scroll, wrong `?jobId=` message | Still working |

## Still open
| # | Level | Problem | Evidence |
|---|---|---|---|
| 1 | Medium | **Apply sends match score `0`** while the screen shows 75%. Seen from both the card and the panel. | Stubbed score 75; request body `matching_score: 0` (`candidate-job-detail-view.component.ts:539`, `candidate-job-details.component.ts:455` pass `job.matching_score`). |
| 2 | Medium | **Location filter lists pieces of addresses** ("India 7", "Maharashtra 3", "Pune 2") instead of cities. | Reproduced. The location fix splits at every comma. |
| 3 | Medium | **Console error on the Saved tab** (`NG02100`, a date shown for the word "Saved"). The tab still works. | Reproduced on opening the Saved tab. The Saved date chip shows 11/30/26; I could not tell if that is the save date or the posted date. |
| 4 | Low | Toast after Apply reads "Application sent to" with no company ("Application sent to View in Applied"). | v2 sends an empty `company_name` (cards say "Unknown Company"). |
| 5 | Low | Job type and Work mode filters do not appear, and job cards show "-" for them. | v2 sends no job type or work mode for these jobs. |
| 6 | Low | "Why this matches you" has no data: the link disappears when clicked. | `match-breakdown` still returns 404. |
| 7 | Low | Search ignores location ("Chennai" finds 0 jobs). The search box says title, company or keyword. | Reproduced. |
| 8 | Low | The assessment link puts the whole assessment object in the URL. | Reproduced. |

## What worked
Login, search, experience / date / salary filters, Clear all, tabs (Recommended, Saved, Not interested, Applied), job selection by mouse and Enter, Save and Not interested with confirm / cancel, Apply and Revoke flows (stubbed), double-click sends one Apply, loading / empty / error states, Retry, assessment button (stubbed), no sideways scrolling from 320 to 1920 px. Paging (not shown with 7 jobs) and the `?jobId=` link to a visible job were not re-run this time.

## Speed (local, not production numbers)

### Page (4 loads, dev server)
| Measure | Run 1 | Run 2 | Now |
|---|---|---|---|
| Job details visible | 1.9 - 3.0 s | 1.5 - 1.6 s | 1.0 - 2.0 s |
| Largest contentful paint | 1.7 - 2.9 s | 1.2 - 1.6 s | 0.9 - 1.7 s |
| Layout shift (target 0.1) | 0.06 | 0.098 | 0.041 |
| Calls on page load | 10 | 8 | 7 |
| JavaScript memory | 20 MB | 20 MB | 20 MB |

The data set is now much smaller (7 jobs), so these numbers are not directly comparable with run 1.

### API (10 calls each)
| Endpoint | Median | Range | Size |
|---|---|---|---|
| GET /api/jobs/ | 386 ms | 197-434 | 7.9 KB (7 jobs) |
| POST /api/jobs/get-match-scores/ | 328 ms | 323-334 | 351 B |
| GET /api/applied-job-details/ | 286 ms | 236-361 | 955 B |
| GET /api/assessments/assessment-list/ | 198 ms | 160-257 | 2 B |
| GET /details/{id}/ (saved) | 193 ms | 187-206 | 894 B |
| GET /disliked/{id}/ | 117 ms | 105-129 | 22 B |
| GET /saved/{id}/ | 110 ms | 106-115 | 19 B |

## Not tested
- The deployed dev site.
- Real Apply and Revoke (and their e-mails), and a real assessment (stubbed).
- Clicking Undo and Remove from saved (my script missed the button; the buttons were seen).
- "Best Match" order (every real score is 0% for this account).
- Production bundle size, paging with many jobs, Firefox, Safari, real phones, screen readers.
