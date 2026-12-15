# Test report: candidate-job-detail-view (14 Dec 2026, second run)

## What was tested
- Local Angular (`localhost:4200`, dev server) + local Django (`localhost:8000`), after the code edits made at 21:55.
- The local Django runs the **old backend** (`DJANGO_ENV=dev`, old dev database).
  The deployed dev site runs the **new v2 backend**, which was not tested.
- Signed in with the test account, 50 jobs, Chromium (playwright-cli).
- Apply and Revoke used **stubbed responses**, because real Apply sends e-mail to the candidate and recruiter.
- Save and Dislike were real and undone afterwards (both lists are empty again).

## Fixed since the first run
| Problem | Result now |
|---|---|
| Script injection (XSS) through a job description | No code ran (`img`, `svg`, `iframe`, `javascript:` link tried) |
| "Assessment Now" did nothing | Opens the assessment rules page |
| No message after Revoke | "Application revoked successfully" shows |
| One failing side call blanked the page | Jobs still show (assessments failure tried) |
| No Retry after a load failure | Retry button reloads the jobs |
| Apply hid the server's reason | "Already applied for this job" shows |
| Apply from the panel showed no message | "Application sent to ..." shows |
| Phone and tablet did not scroll to job details | Scrolls (details start 90-250 px from the top) |
| `[object Object]` as location | Real place names on cards and panel |
| Dislike caused a `toString` error | No errors |
| Changing page kept the old job in the panel | Shows the first job of the new page |
| Wrong `?jobId=` was silent | Says the job was not found |
| Panel empty while loading | "Loading job details..." |
| Extra calls on each job click | 1 call per click (was 3) |

## Still open
| # | Level | Problem | Evidence |
|---|---|---|---|
| 1 | High | Job cards still show **Save** and **Not interested**, though v2 has no route for them, so they should fail there. On the old backend the job disappears with no way to see or undo it. | v2: from the first run's code reading. Old backend: reproduced. |
| 2 | High | Old backend only: a signed-in user can read or change another user's saved and disliked lists. | Code reading in the first run (`job_detail_view/views.py`); not tried. |
| 3 | Medium | **Apply sends match score `0`** while the screen shows another score. | Shown 75, sent 0, from both the card and the panel. The code passes `job.matching_score`, not the fetched score. |
| 4 | Medium | **Location filter lists parts of addresses** ("India 50", "Karnataka 8", "Bengaluru 8") instead of places. New with the location fix, which splits at every comma. | Reproduced. On v2, which sends a comma-joined string, the same is expected (not tested). |
| 5 | Low | "Why this matches you" still has no data: the link shows, then disappears when clicked. | `match-breakdown` returns 404. |
| 6 | Low | The assessment link puts the whole assessment object in the URL. | Reproduced. |

## What worked
Login, search, all filters except the location options noted above, Clear all, paging, job links, Apply and Revoke confirm / cancel, double-click sends one Apply, empty and error states, no sideways scrolling from 320 to 1920 px.

One side note: the first sign-in attempt in the test browser sent no request (clicked about 2 s after filling the form). Waiting 5 s worked. Likely the Cloudflare check was not ready; not investigated.

## Speed (local, not production numbers)

### Page (4 loads, dev server)
| Measure | First run | Now |
|---|---|---|
| Job details visible | 1.9 - 3.0 s | 1.5 - 1.6 s |
| Largest contentful paint | 1.7 - 2.9 s | 1.2 - 1.6 s |
| Calls on page load | 10 | 8 |
| Layout shift (CLS, target 0.1) | 0.06 | 0.098 (just within) |
| JavaScript memory | about 20 MB | about 20 MB |

### API (10 calls each)
| Endpoint | Median | Range |
|---|---|---|
| GET /api/jobs/ (90 KB) | 579 ms | 571-1610 |
| GET /api/assessments/assessment-list/ | 503 ms | 343-766 |
| GET /disliked/{id}/ | 442 ms | 286-641 |
| GET /api/applied-job-details/ | 289 ms | 284-314 |
| GET /saved/{id}/ | 289 ms | 282-309 |
| GET /details/{id}/ | 288 ms | 286-297 |
| POST /api/jobs/get-match-scores/ | 289 ms | 285-312 |

Most of each call's time is the distance to the cloud database, so differences between runs are mostly network.

## Not tested
- The deployed dev site and the v2 backend.
- Real Apply and Revoke (and their e-mails), and a real assessment (stubbed).
- "Best Match" order (every real score is 0% for this account).
- Production bundle size and the `/candidate-home` call count (not re-measured).
- Firefox, Safari, real phones, screen readers.
