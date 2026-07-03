# Product Security, AI Guardrails & Testing Strategy
### Secure Enterprise Callout Verification Pipeline — Beeceptor HTTP Callout Automation

This document defines the security boundaries this project operates within, the rules any AI coding assistant must follow when modifying this codebase, the testing strategy this suite implements, and a curated set of accurate reference material to keep both human and AI contributors from hallucinating features that don't exist.

---

## 1. Security Philosophy

The threat model here is narrow and honest: this is a **test-automation** project against a **public mock-API platform**, not a production system handling real user data. The security posture is proportionate to that — it focuses on the three failure modes that actually matter for a project like this: **secret leakage, orphaned cloud resources, and predictable/scrapeable infrastructure.** It does not pretend to defend against threats (e.g., nation-state actors, supply-chain compromise of Playwright itself) that are out of scope for a pre-screening assignment.

---

## 2. Threat Mitigation Matrix

| Threat | Attack Vector | Mitigation | Enforced By |
|---|---|---|---|
| **Secret leakage** | Token hardcoded in source, committed to a public repo | Token lives only in `.env`, read via `process.env` at runtime | `.gitignore` + `dotenv` + code review discipline |
| **Orphaned mock resources** | Test fails mid-run; cleanup code after the assertion never executes | Teardown registered in `test.afterEach`, which Playwright guarantees runs regardless of pass/fail/throw | Playwright's test lifecycle contract, not application logic |
| **Guessable/scrapeable endpoints** | Static subdomain name is discoverable in git history or by brute-forcing common names | `crypto.randomBytes(6)` generates a 12-hex-char seed per run; endpoint never appears in source | Node's `crypto` module (CSPRNG, not `Math.random()`) |
| **TLS downgrade / MITM** | A misconfigured or compromised network path silently accepts an invalid certificate | `ignoreHTTPSErrors: false` in `playwright.config.js` — the suite fails loudly instead of masking it | Playwright config, enforced globally |
| **Sensitive data in transit** | Real PII or production data used as test payload, forwarded to a third party | Payload is synthetic (`transaction_id`, `node_status`) and forwarded only to `httpbin.org`, a purpose-built public echo service | Test design — never source real data for this suite |
| **CI credential exposure** | Token pasted into a GitHub Actions YAML file in plaintext | Token supplied via GitHub Actions **Secrets**, injected as an environment variable at runtime, never printed in logs | GitHub repository settings (outside this codebase) |
| **Silent teardown failure** | Cleanup throws and the error is swallowed, giving false confidence that the account is clean | `absoluteFailsafeTeardown()` catches its own errors and logs a visible `[teardown-warning]` rather than failing silently | Explicit try/catch with logging, not a bare catch-and-ignore |

---

## 3. AI Guardrails

Any AI coding assistant (GitHub Copilot, Claude, or otherwise) operating on this repository — whether autocompleting a line, generating a PR, or refactoring a file — **must** follow these rules. They are non-negotiable constraints on the codebase's core safety properties, not style preferences.

### 3.1 Hard Rules

1. **Never hardcode an endpoint, subdomain, or URL that identifies a live Beeceptor mock server.** All endpoint identity must continue to originate from `crypto.randomBytes(...)` at runtime. If a suggestion introduces a literal string like `my-test.free.beeceptor.com`, reject it.
2. **Never remove, comment out, or make conditional the `test.afterEach` teardown hook.** Teardown must remain unconditional at the `describe` block level. If an AI assistant proposes moving cleanup logic to the end of the test body "for simplicity," reject it — that reintroduces the orphaned-resource risk this architecture exists to close.
3. **Never generate drone, aerial, or airspace-related telemetry payloads or field names.** This project's synthetic data domain is restricted to **ground-based computer-vision tracking** (e.g., `node_status`, `transaction_id`, camera/sensor node identifiers). If asked to "add more realistic sample data," an AI assistant should stay within that domain and should not introduce altitude, GPS-flight-path, or UAV-control-adjacent fields.
4. **Never commit, print, or suggest hardcoding the contents of `.env`.** `BEECEPTOR_AUTH_TOKEN` and any future secret must only ever be referenced via `process.env`.
5. **Never relax `ignoreHTTPSErrors` to `true`**, even temporarily "to fix a local certificate issue." Fix the underlying certificate problem instead.
6. **Never suppress a teardown error silently.** A `catch {}` with no logging is not acceptable — see the try/catch pattern in `absoluteFailsafeTeardown()`.

### 3.2 Guidance for Extending the Suite

- New page-object methods belong in `pages/`, never inline in a spec file.
- New selectors should prefer `getByRole` / `getByLabel` / `getByTestId` over positional (`nth-of-type`) selectors where Beeceptor's markup allows it — see Section 5 below.
- New test data must remain synthetic and non-identifying.
- Beeceptor also ships a built-in **AI Rules Generator** feature for scoping how AI assistants interact with a given mock server's configuration directly inside the platform (`https://beeceptor.com/docs/ai-assistant`). That is a complementary, platform-level control and does not replace the repository-level rules above.

---

## 4. Testing Strategy

### 4.1 Where This Suite Sits

This is a **black-box, end-to-end boundary test** — it exercises Beeceptor exactly as a real user or integration would: through the dashboard UI for configuration, and through a real HTTP call for validation. It intentionally does not:

- Unit-test Beeceptor's internal template engine (that's Beeceptor's own responsibility, not this candidate integration's).
- Load-test or stress-test the callout feature (out of scope for a functional pre-screening assignment).
- Attempt multi-browser matrix testing by default — Chromium is sufficient to prove the workflow; the config leaves the door open to add `firefox`/`webkit` projects later without any test-code changes.

### 4.2 What "Passing" Actually Proves

The single test in this suite is intentionally dense — it validates four distinct claims in one run:

1. **Provisioning works** — a new Beeceptor endpoint can be created programmatically via the UI.
2. **Configuration works** — an HTTP Callout rule can be created, targeting an external URL, with synchronous response behavior.
3. **Data transformation is correct** — the payload that arrives at the downstream service (httpbin) matches what was sent to Beeceptor, proving the template-forwarding (`{{oReqBody 'target_field'}}`) behaves as documented.
4. **Cleanup is guaranteed** — verified structurally by the `afterEach` hook running on every execution path, not just the happy path.

### 4.3 Known Limitation (Tracked, Not Hidden)

The current selectors (`select:nth-of-type(1)`, etc.) are positional and were extracted directly from the live DOM as instructed by the assignment brief. They work today, but they are the single most fragile part of this codebase — a reordered form field breaks them silently. The recommended follow-up (outside this assignment's immediate scope) is to scope selectors more tightly within the `div[role="dialog"]` container by visible label text, which is already partially done in the Document 2 scaffolding (`selectOption({ label: ... })` rather than blind index selection).

---

## 5. Reference Material

Curated to prevent hallucination — every technical claim in these three documents traces back to one of the following, current as of this writing:

**Beeceptor (feature source of truth)**
- HTTP Callout Rule: https://beeceptor.com/docs/proxy-rule-http-callout/
- Create an Endpoint: https://beeceptor.com/docs/create-endpoint
- Mock Rules & Request Matching: https://beeceptor.com/docs/mock-rules
- Template Engine: https://beeceptor.com/docs/template-engine
- API Connections (OAuth for callouts): https://beeceptor.com/docs/api-connections
- AI Rules Generator: https://beeceptor.com/docs/ai-assistant
- Request History: https://beeceptor.com/docs/query-mock-request-history
- Beeceptor API Documentation (V2): https://beeceptor.com/docs/api/beeceptor-api

**Playwright (automation framework source of truth)**
- Installation & Getting Started: https://playwright.dev/docs/intro
- Test Configuration: https://playwright.dev/docs/test-configuration
- API Testing (`request` fixture): https://playwright.dev/docs/api-testing
- Test Hooks (`test.afterEach`, `test.step`): https://playwright.dev/docs/api/class-test

**Supporting infrastructure**
- httpbin (safe public reflector): https://httpbin.org
- Node.js `crypto` module: https://nodejs.org/api/crypto.html
- `dotenv` on npm: https://www.npmjs.com/package/dotenv

If a future contributor (human or AI) needs to justify a change to this project's behavior, the expectation is that the justification cites one of the sources above rather than an assumption about how Beeceptor or Playwright "probably" works.
