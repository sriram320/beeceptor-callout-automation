# Project Architecture & Technical Blueprint
### Secure Enterprise Callout Verification Pipeline — Beeceptor HTTP Callout Automation

**Prepared for:** Beeceptor — Software Developer Intern (Pre-Screening Assignment)
**Component:** Automated E2E validation of the Proxy/HTTP Callout Rule feature
**Stack:** Playwright (Node.js), Page Object Model, Node `crypto`, dotenv

---

## 1. Executive Summary

This project automates Beeceptor's **Proxy or Callout Rule** feature end-to-end: it provisions an isolated mock endpoint, configures a callout rule that forwards incoming payloads to a downstream service, fires a real HTTP request against that endpoint, and asserts that the forwarded payload arrived intact — then tears everything down, unconditionally.

The brief for this assignment is deliberately minimal ("write a script that opens Beeceptor, configures a rule, verifies it works, cleans up"). A minimal script satisfies the letter of that brief but not the spirit of an internship that expects "APIs, automation, and developer tools" thinking. The design goal here was to answer a harder question: **what would this look like if Beeceptor's own QA team had to run it in CI, every day, against a UI that occasionally changes, without ever leaking a credential or leaving mock servers scattered across the account?**

That question is what produced the **Hybrid Secure Architecture** — a deliberate fusion of two patterns that are normally discussed separately:

1. **Page Object Model (POM)** — for maintainability of UI automation.
2. **Secure Ephemeral Architecture** — for the safety and hygiene properties that a UI-test framework alone does not give you.

Neither pattern alone solves the actual production problem. POM alone gives you clean code but says nothing about credentials, collisions, or cleanup. A "secure" script with all logic inline gives you safety but becomes unmaintainable the moment Beeceptor's dashboard markup changes. Combining them is what makes this "enterprise-ready" rather than "assignment-ready."

---

## 2. Why This Is Not "Just a Script"

A throwaway script that hardcodes a subdomain, clicks through the UI, and asserts a status code will pass the assignment once. It fails in every realistic engineering context:

| Naive Script Approach | Failure Mode in Practice |
|---|---|
| Hardcoded subdomain (`my-test-endpoint`) | Second CI run collides with the first; parallel runs collide with each other; a public GitHub repo exposes a guessable, permanent mock URL. |
| Inline `page.click(...)` calls scattered through the test | One dashboard markup change breaks every test file; no single place to fix a selector. |
| Manual or "best-effort" cleanup at the end of the happy path | A failed assertion skips cleanup entirely — the endpoint and its rules leak into the account forever ("orphaned resources"). |
| Token pasted into the script for convenience | Token is now in git history permanently, even if later removed. |

The architecture in this repository closes each of those gaps structurally, not by convention or developer discipline — the mechanism itself makes the unsafe path unavailable.

---

## 3. Architectural Pattern: Hybrid Secure Architecture

### 3.1 Layer 1 — Page Object Model (Maintainability)

All UI interaction is isolated inside `pages/SecureBeeceptorDashboard.js`. The spec file (`tests/e2e-callout.spec.js`) never touches a selector directly — it only calls intention-revealing methods (`createIsolatedSubdomain()`, `configureDynamicProxy()`, `absoluteFailsafeTeardown()`). This is the standard POM contract: **the test describes *what* should happen; the page object owns *how* it happens.**

The practical payoff is selector resilience. Beeceptor's callout dialog is currently addressed with structural selectors (`select:nth-of-type(1)`, `select:nth-of-type(3)`, etc.) because the form fields are not individually `data-testid`'d. That's a reasonable starting point extracted directly from the live DOM, but structural selectors are inherently fragile — a reordered field breaks every test that references it by position. Centralizing them in one class means a markup change requires exactly one file to be touched, not a search-and-replace across the suite. (Section 7 of the Security document flags this as a tracked technical-debt item with a concrete mitigation path.)

### 3.2 Layer 2 — Secure Ephemeral Architecture (Safety)

This layer is what elevates the project from "a POM-based test" to "a pipeline safe enough to run unattended in CI." It rests on three guarantees:

- **Cryptographic isolation.** `crypto.randomBytes(6).toString('hex')` generates a 12-character random seed, giving subdomains like `vision-node-a1b2c3d4e5f6`. This is not cosmetic — Beeceptor endpoint names must be 5–40 characters, start with a letter, and use only dashes as separators, which this naming scheme satisfies by construction. A random seed means every test run — local, CI, or ten parallel CI shards — gets a unique, collision-free, non-guessable mock server. Nothing about the endpoint is ever committed to source control, so a public GitHub repo reveals zero live infrastructure.

- **Failsafe teardown.** `test.afterEach` is registered independently of the test body and runs regardless of whether the test passed, failed, or threw partway through. This is the difference between "cleanup that usually happens" and "cleanup that is guaranteed by the test runner's own lifecycle contract."

- **Zero-knowledge secrets.** Nothing sensitive is a string literal in the codebase. `BEECEPTOR_AUTH_TOKEN` (and any future credential) is read from `process.env` at runtime, sourced from a `.env` file that is git-ignored by convention. `playwright.config.js` sets `ignoreHTTPSErrors: false` explicitly, so the suite fails loudly on a broken or downgraded TLS chain instead of silently trusting it — an easy thing to get wrong when a test is written under time pressure.

### 3.3 Why the Combination Matters

| | POM alone | Ephemeral Security alone | Hybrid (this project) |
|---|---|---|---|
| Survives a UI markup change | Yes | No (logic is inline, scattered) | Yes |
| Survives parallel/CI execution without collisions | No (usually assumes a fixed endpoint) | Yes | Yes |
| Leaves no orphaned mock servers on failure | Depends on test author discipline | Yes, if teardown is structural | Yes, structurally guaranteed |
| Safe to open-source the repository | No (fixed endpoints/tokens leak) | Yes | Yes |

This is the argument for calling it "enterprise-ready": each property is enforced by the framework's own mechanics (constructor logic, `afterEach`, environment variables, config flags) rather than relying on the next engineer to remember a rule.

---

## 4. System Components

| File | Responsibility | Analogy |
|---|---|---|
| `playwright.config.js` | Global test configuration: base URL, TLS strictness, failure screenshots | The environment contract |
| `.env` (git-ignored) | Runtime secrets (`BEECEPTOR_AUTH_TOKEN`) | The vault |
| `pages/SecureBeeceptorDashboard.js` | UI automation + ephemeral identity generation + teardown | The "driver" for Beeceptor's dashboard |
| `tests/e2e-callout.spec.js` | Orchestration, business assertions, lifecycle hooks | The test scenario |

---

## 5. End-to-End Data Flow

The pipeline involves two independent HTTP round trips, chained by Beeceptor's callout engine:

```
┌─────────────┐      1. UI automation       ┌──────────────────────┐
│  Playwright  │ ───────────────────────────▶│  Beeceptor Dashboard  │
│  (page ctx)  │   creates endpoint +         │  vision-node-xxxx     │
│              │   configures callout rule    │  .free.beeceptor.com  │
└─────────────┘                              └───────────┬──────────┘
                                                          │
                              2. Original request         │
      ┌───────────────┐   POST /cv-inbound-stream        │
      │  Playwright   │ ─────────────────────────────────▶
      │ (request ctx) │   { transaction_id, node_status } │
      └───────┬───────┘                                   │
              │                                            │ 3. HTTP Callout
              │                                            │  (synchronous,
              │                                            │   template-forwarded
              │                                            │   payload)
              │                                            ▼
              │                                   ┌──────────────────┐
              │                                   │  httpbin.org/post │
              │                                   │  (safe reflector)  │
              │                                   └────────┬───────────┘
              │       4. Callout response is                │
              │          routed back to the                 │
              │          original caller (sync mode)         │
              │◀──────────────────────────────────────────────┘
              │
              ▼
      5. Assertion:
      status === 200
      body.json.node_status === "SYSTEM_ONLINE"
```

**Step-by-step:**

1. **UI provisioning** — `createIsolatedSubdomain()` drives the browser to create a fresh, randomly-named Beeceptor endpoint.
2. **UI configuration** — `configureDynamicProxy()` opens the "Create Proxy or Callout" dialog and defines: the inbound path (`/cv-inbound-stream`), the callout target (`https://httpbin.org/post`), and — critically — the **response behavior set to "Wait for Callout Response" (synchronous)**. This last detail is not cosmetic: the test's final assertion inspects `payloadJson.json`, which is httpbin's own response envelope. That structure is only visible to the caller if Beeceptor is configured to relay the callout's real response back, rather than returning an instant mock response (asynchronous mode). Synchronous mode is therefore a functional requirement of this specific test design, not just a default choice.
3. **Original request** — the `request` fixture (Playwright's API-testing context, independent of the browser) fires a real `POST` against the freshly provisioned endpoint, carrying a synthetic, non-sensitive payload.
4. **HTTP Callout** — Beeceptor's engine matches the rule, rewrites the payload using its template engine (`{{oReqBody 'target_field'}}`), and forwards it to `httpbin.org/post`, a well-known, publicly safe echo service maintained for exactly this purpose. Using a real external reflector (rather than mocking it) proves that Beeceptor's callout actually left the platform and hit a live third party — a materially stronger assertion than checking that a rule merely *exists*.
5. **Response relay** — because synchronous behavior was selected, httpbin's response is routed back through Beeceptor to the original caller.
6. **Assertion** — Playwright validates both the transport (`status() === 200`) and the business payload (`node_status` survived the round trip unmodified), proving the callout's data transformation is correct, not just that a request happened.
7. **Teardown** — regardless of outcome, `absoluteFailsafeTeardown()` deletes the rule via the UI so the account returns to a clean state.

This chain — **browser automation → real network egress → third-party reflection → API-level assertion → guaranteed cleanup** — is what justifies calling this a "pipeline" rather than a script.

---

## 6. Why This Fits a Modern CI/CD Environment

- **Idempotent by construction.** Every run generates its own namespace (the random subdomain), so the suite can run on every commit, in parallel shards, without a shared-state cleanup step between runs.
- **Fails safely, not silently.** `ignoreHTTPSErrors: false` and `screenshot: 'only-on-failure'` mean a CI failure produces immediate, actionable evidence (a screenshot at the point of failure) instead of a bare stack trace.
- **No environment-specific setup.** Because identity is generated at runtime and secrets are environment-variable-driven, the same test suite runs unmodified on a developer laptop, a GitHub Actions runner, or any other CI provider — only the `.env`/CI-secret injection changes.
- **Deterministic external dependency.** `httpbin.org` is a stable, purpose-built reflector rather than a mocked or unpredictable third party, keeping the "real network call" honest without introducing flakiness from an unrelated production API.
- **Auditable by design.** Beeceptor's own request history logs every original request and its corresponding callout (see the *Webhook Storage and Routing* use case in Beeceptor's docs), which gives a second, independent verification surface beyond the test's own assertions if a run needs to be debugged after the fact.

---

## 7. Summary of Architectural Decisions

| Decision | Enterprise Rationale |
|---|---|
| Ephemeral, crypto-random subdomains | Eliminates collisions across parallel/CI runs; prevents scraping of hardcoded infrastructure from a public repo |
| POM separation (`pages/` vs `tests/`) | Isolates selector churn from business-logic churn; one class to update per UI change |
| `test.afterEach` failsafe teardown | Guarantees zero orphaned mock servers even on assertion failure or a thrown exception |
| `.env` + `process.env` for secrets | No secret ever enters git history; CI injects secrets via its own secret store |
| `ignoreHTTPSErrors: false` | Fails loudly on TLS misconfiguration instead of masking it |
| Synchronous callout + real reflector (httpbin) | Proves actual payload transformation and network egress, not just rule existence |
| `test.step()` segmentation | Produces a readable, timestamped trace in CI reports for fast triage |

The next document, the **Implementation Runbook**, walks through building this from an empty directory to a passing, green test run.
