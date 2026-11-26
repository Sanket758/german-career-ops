# Learnings — LinkedIn Germany Easy Apply Campaign

Project: german-career-ops
Date: 2026-11-10
Source: Session applying to AI / Computer Vision Engineer roles in Germany via LinkedIn Easy Apply (new UI, CDP-attached Brave)

---

## 1. Patterns Discovered

### Pattern: CDP-attach to existing logged-in browser
**Context:** LinkedIn requires a persistent logged-in session. Launching a fresh Playwright Chromium would force re-login and trigger bot detection.  
**Implementation:** `chromium.connectOverCDP('http://127.0.0.1:9222')` attaches to the user's already-running Brave profile with existing LinkedIn cookies. Never launch a separate browser for LinkedIn.

**Example:**
```js
const browser = await chromium.connectOverCDP('http://127.0.0.1:9222', { timeout: 60000 });
const page = browser.contexts()[0].pages().find(p => p.url().includes('linkedin.com/jobs'));
```

---

### Pattern: Click visible select-card text, not hidden radio input
**Context:** LinkedIn resume/option radio inputs are often pre-checked, but clicking the hidden `<input>` doesn't update React state, leaving "Next" inert.  
**Implementation:** Use `dialog.getByText(RESUME_NAME).first().click()` to click the visible card row, then verify `input[type=radio].checked`.

**Example:**
```js
const card = dialog.getByText(RESUME_NAME, { exact: false }).first();
await card.click({ timeout: 5000 });
const ok = await dialog.evaluate((top, name) => [...top.querySelectorAll('input[type=radio]')]
  .find(r => (r.getAttribute('aria-label') || '').includes(name))?.checked, RESUME_NAME);
```

---

### Pattern: Persistent JD pre-screen + blocked-list persistence
**Context:** Card-title filtering alone isn't enough — LinkedIn surfaces security/consulting/ML roles under AI/CV keywords. Reading the job description *before* applying prevents wrong submissions and avoids re-processing the same bad roles across runs.  
**Implementation:** `verifyJobDescription(page)` scans page text for security/cyber terms; if found, the job is pushed to `blockedJobs` and written to `data/linkedin-apply-v2-blocked.json` so it's skipped forever.

**Example:**
```js
if (!jd.ok) {
  const jdKey = jobKey(card.company, card.title);
  if (!blockedJobs.some(job => job.key === jdKey)) {
    blockedJobs.push({ key: jdKey, company: card.company, title: card.title, jobId: selectedJobId || '', reason: jd.reason });
    writeFileSync(blockedFile, JSON.stringify(blockedJobs, null, 2) + '\n');
  }
  continue;
}
```

---

### Pattern: Separate dedup `history` from run counter `applied`
**Context:** Seeding prior submissions into `applied` and using it for both dedup and the `--limit` cap meant 18 historical rows left only ~2 slots for new applications.  
**Implementation:** `history` = all prior submissions (dedup only); `applied` = this-run submissions only (counts toward limit).

**Example:**
```js
if (applied.length >= LIMIT) break;
// dedup checks use [...history, ...applied]
```

---

### Pattern: In-run attempted-Set dedup to survive pagination failures
**Context:** Pagination can re-render the same cards, causing the script to re-process already-attempted jobs.  
**Implementation:** A `Set` of job keys tracked within the run; if a page yields zero new attempts AND attempts were made earlier, break to the next keyword.

**Example:**
```js
const attempted = new Set();
if (attempted.has(cardKey)) { continue; }
attempted.add(cardKey);
// after page loop:
if (processedThisPage === 0 && attempted.size > 0) break;
```

---

## 2. Best Practices Applied

| # | Practice | Why it works | When to apply |
|---|----------|--------------|---------------|
| 1 | **Dry-run before real submissions** | `--dry-run --one` reaches LinkedIn's review page without clicking Submit, validating answers/resume/footer handling without committing. | Before every real submission run, especially after driver changes. |
| 2 | **Confirm submission via confirmation text** | The driver checks `document.body.innerText` for "application sent"/German equivalents after Submit. A click without confirmation is `UNCONFIRMED`, not `APPLIED`. | Every application — never trust a button click alone. |
| 3 | **Run mandated tracker pipeline in order** | `verify → normalize → dedup → merge → verify`; never hand-edit `data/applications.md`. | After every batch of TSV additions. |
| 4 | **Tolerate optional/crash-prone UI** | Wrap `calendar.waitFor` in try/catch; treat missing calendar as unanswered, not fatal. | Date pickers, consent modals, popups. |
| 5 | **Answer sponsorship inverse correctly** | "Right to work without sponsorship" ≠ "need sponsorship". For Germany (§20 visa) the answer is "Yes". | German forms (§20 job-seeker visa, no employer sponsorship needed). |

---

## 3. Mistakes to Avoid

| # | Mistake | What went wrong | How to prevent |
|---|---------|-----------------|----------------|
| 1 | Launching a separate Playwright Chromium for LinkedIn | No login session; forces re-login, triggers bot detection. | Attach to Brave on CDP port 9222 instead. |
| 2 | Clicking hidden radio inputs on resume/option selection | Clicking hidden input doesn't update React state; Next stays inert. | Click visible card text via `getByText().first().click()`. |
| 3 | Returning early from German contact forms | German `Kontaktinfo` can render email/phone/country-code empty. | Fall through to generic field loop that fills them. |
| 4 | Answering "without need for sponsorship" as "No" | That's the inverse of "need sponsorship"; correct answer for §20 visa is "Yes". | Add specific inverse rule before generic sponsor rule. |
| 5 | Treating resume-step loops as fatal | Some jobs loop on resume/education; retry, discard draft, move on. | Retry N times, then discard draft and continue. |
| 6 | Relying on `\bintern\b` alone | "Internship" doesn't match `\bintern\b`. | Include `internship` in the intern-filter regex. |

---

## 4. Reusable Code Snippets

### German work-authorization (§20 visa, no sponsorship needed)
```js
// Inverse rule — must come BEFORE the generic sponsor rule
if (/right to work.*without|authorized to work without|without.*need.*sponsor|ohne sponsoring/.test(q)) {
  return isGermany ? yesNo() : noNo();
}
if (/require.*sponsor|need.*sponsor|sponsorship for/.test(q)) {
  return isGermany ? noNo() : yesNo();  // German MSc = no sponsorship needed
}
if (/legally .*work|berechtigt.*arbeiten|aufenthaltstitel/.test(q)) {
  return isGermany ? yesNo() : noNo();
}
```

### Consent / privacy-notice answer
```js
if (/einverstanden|zustimm|datenschutz|privacy policy|terms (and|&) conditions|consent|agree to|applicant privacy|privacy notice|confirm that you have read/.test(q)) return yesNo();
```

### German contact-field facts
```js
if (/e-?mail/.test(q)) return 'gadgesanket75@gmail.com';
if (/phone country code|ländervorwahl/.test(q)) return pick(['Germany (+49)', '+49']) || '+49';
if (/handynummer|telefon/.test(q)) return '17676475359';
if (/first name|vorname/.test(q)) return 'Sanket';
if (/last name|nachname/.test(q)) return 'Gadge';
if (/full name|vollständiger name/.test(q)) return 'Sanket Sadashiv Gadge';
```

### Calendar picker tolerance (don't crash if absent)
```js
let calendarVisible = false;
try { await calendar.waitFor({ state: 'visible', timeout: 3000 }); calendarVisible = true; } catch {}
if (!calendarVisible) {
  log('  date calendar did not appear');
  unanswered.push(f.question || 'start date');
  continue;
}
```

---

## 5. Campaign Outcome Summary

- **Goal:** 20 applications (10 AI Engineer + 10 Computer Vision Engineer) in Germany.
- **Submitted:** 12 confirmed LinkedIn Easy Apply submissions (all distinct jobIds, none cybersecurity).
- **Reason for 12/20:** German Easy Apply surface for junior/mid AI/CV roles exhausted. Remaining cards were senior-level, already-applied, cybersecurity, skills-not-in-profile, or UI-looped (discarded, not submitted).
- **Tracker:** Pipeline clean — `verify → normalize → dedup → merge → verify` passed with no pending TSVs. 9 new tracker rows added (#149–#160 minus 3 deduped THRYVE/Jobgether duplicates).
- **Cover letter:** `output/cover-letter-cv-ai-generic.pdf` (1 page, A4, German, CV/AI-focused, includes §20 work authorization and €50K salary expectation).
- **Runbook:** `docs/brain/runbooks/linkedin-de-easyapply-new-ui.md` documents the Germany mode and all gotchas for future sessions.
