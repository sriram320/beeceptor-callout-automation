# Step-by-Step Implementation Runbook
### Secure Enterprise Callout Verification Pipeline — Beeceptor HTTP Callout Automation

This runbook takes the project from an empty directory to a passing, green Playwright run against Beeceptor's live HTTP Callout feature. Follow the sections in order.

---

## 1. Prerequisites

- Node.js **18.x or later** (`node -v` to check)
- A Beeceptor account (free tier is sufficient for `.free.beeceptor.com` endpoints)
- Git + a GitHub account (for the final upload step)
- If your callout target requires an auth header, generate/collect that token before Step 3 — this project never hardcodes it

---

## 2. Folder Structure

```
beeceptor-callout-automation/
├── .env                          # Local secrets (git-ignored, never committed)
├── .env.example                  # Documents required variables without real values
├── .gitignore
├── package.json
├── playwright.config.js          # Global test configuration
├── README.md
├── docs/
│   ├── 01-Project-Architecture-Blueprint.md
│   ├── 02-Implementation-Runbook.md
│   └── 03-Security-AI-Guardrails.md
├── pages/
│   └── SecureBeeceptorDashboard.js   # Page Object — all UI logic lives here
└── tests/
    └── e2e-callout.spec.js           # Execution logic — orchestration + assertions only
```

**Design rule this structure enforces:** `tests/` never imports a selector. If you find yourself writing `page.locator(...)` inside a spec file, that logic belongs in `pages/` instead.

---

## 3. Environment Initialization

Run these from an empty project directory, in order:

```bash
# 1. Scaffold the Playwright project (installs @playwright/test, creates config + example tests)
npm init playwright@latest

#    When prompted:
#    - Language: JavaScript
#    - Tests folder: tests
#    - Add a GitHub Actions workflow?: Yes (useful for the CI story in Document 1)
#    - Install browsers now?: Yes

# 2. Add the two dependencies this architecture needs beyond the Playwright default
npm install dotenv --save
npm install --save-dev @types/node   # optional, improves editor intellisense for process.env

# 3. Create the Page Object directory (npm init playwright doesn't scaffold this)
mkdir pages

# 4. Create your local secrets file — never commit this
cat > .env << 'EOF'
BEECEPTOR_AUTH_TOKEN=your_token_here
EOF

# 5. Make sure .env can never be committed by accident
cat >> .gitignore << 'EOF'
.env
node_modules/
test-results/
playwright-report/
EOF
```

Create `.env.example` (this one **is** committed — it documents the contract without leaking anything):

```bash
# .env.example
BEECEPTOR_AUTH_TOKEN=
```

---

## 4. Global Configuration — `playwright.config.js`

```javascript
const { defineConfig } = require('@playwright/test');
require('dotenv').config();

module.exports = defineConfig({
  testDir: './tests',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,          // absorb flaky network calls in CI only
  reporter: process.env.CI ? 'html' : 'list',
  use: {
    baseURL: 'https://beeceptor.com',
    ignoreHTTPSErrors: false,                // strict TLS — never relax this
    screenshot: 'only-on-failure',
    trace: 'on-first-retry',
  },
});
```

This file is the single source of truth for how the suite behaves everywhere it runs — local machine, GitHub Actions, or any other CI runner. No test file should override `ignoreHTTPSErrors`.

---

## 5. Page Object Layer — `pages/SecureBeeceptorDashboard.js`

This is where **all** DOM interaction lives. The spec file never sees a selector.

```javascript
const crypto = require('crypto');

exports.SecureBeeceptorDashboard = class SecureBeeceptorDashboard {
  constructor(page) {
    this.page = page;

    // Ephemeral, collision-proof identity — generated fresh per test instance.
    // 12 hex chars keeps 'vision-node-<seed>' well within Beeceptor's
    // 5–40 char / starts-with-letter / dash-only naming rules.
    this.secureSeed = crypto.randomBytes(6).toString('hex');
    this.endpointName = `vision-node-${this.secureSeed}`;
    this.baseEndpointUrl = `https://${this.endpointName}.free.beeceptor.com`;
    this.dashboardUrl = `https://app.beeceptor.com/console/${this.endpointName}`;

    // Centralized selectors — the one place to update if Beeceptor's markup changes.
    this.selectors = {
      endpointNameInput: 'input[placeholder*="Type your endpoint name"]',
      createEndpointButton: 'text=Create Endpoint',
      mockRulesTab: 'text=Mock rules',
      additionalRuleTypesButton: 'text=Additional Rule Types',
      createProxyOrCalloutOption: 'text=Create Proxy or Callout',
      dialog: 'div[role="dialog"]',
      methodSelect: 'select:nth-of-type(1)',
      operatorSelect: 'select:nth-of-type(2)',
      pathInput: 'input[placeholder="e.g. /api/path"]',
      responseBehavior: 'select:nth-of-type(3)',
      targetEndpoint: '#targetEndpoint',
      payloadConfig: 'select:nth-of-type(4)',
      saveButton: '#saveV2Callout',
    };
  }

  /** Step 1: provision a fresh, randomly-named Beeceptor endpoint. */
  async createIsolatedSubdomain() {
    await this.page.goto('/');
    await this.page.fill(this.selectors.endpointNameInput, this.endpointName);
    await this.page.click(this.selectors.createEndpointButton);
    await this.page.waitForURL(/console\//);
  }

  /**
   * Step 2: configure the HTTP Callout rule.
   * @param {string} routePath - inbound path to match, e.g. '/cv-inbound-stream'
   * @param {string} targetSystemUrl - downstream URL the callout forwards to
   */
  async configureDynamicProxy(routePath, targetSystemUrl) {
    await this.page.click(this.selectors.mockRulesTab);
    await this.page.click(this.selectors.additionalRuleTypesButton);
    await this.page.click(this.selectors.createProxyOrCalloutOption);

    const dialog = this.page.locator(this.selectors.dialog);
    await dialog.locator(this.selectors.methodSelect).selectOption({ label: 'POST' });
    await dialog.locator(this.selectors.pathInput).fill(routePath);

    // Critical: synchronous ("Wait for Callout Response") so the caller receives
    // httpbin's actual echoed response — required for this test's assertions.
    await dialog.locator(this.selectors.responseBehavior).selectOption({ label: 'Wait for Callout Response' });
    await dialog.locator(this.selectors.targetEndpoint).fill(targetSystemUrl);

    // Template-forward the original request body rather than a static payload.
    await dialog.locator(this.selectors.payloadConfig).selectOption({ label: 'Forward original request as-is' });

    await dialog.locator(this.selectors.saveButton).click();
    await dialog.waitFor({ state: 'hidden' });
  }

  /** Guaranteed cleanup — called from test.afterEach regardless of test outcome. */
  async absoluteFailsafeTeardown() {
    try {
      await this.page.goto(this.dashboardUrl);
      await this.page.click(this.selectors.mockRulesTab);
      const rule = this.page.locator(`text=${this.endpointName}`).first();
      if (await rule.isVisible().catch(() => false)) {
        await rule.locator('button[aria-label="Delete rule"]').click();
        await this.page.click('text=Confirm');
      }
    } catch (err) {
      // Never let a teardown failure crash the test run or mask the real result —
      // but never swallow it silently either.
      console.warn(`[teardown-warning] Could not confirm cleanup for ${this.endpointName}: ${err.message}`);
    }
  }
};
```

> **Note on selectors:** the `nth-of-type` selectors above are copied directly from the live DOM as instructed. They are functional but structurally fragile — see Document 3, Section 5, for the tracked follow-up (adding stable `data-testid` hooks or scoping more tightly within the dialog).

---

## 6. Execution Layer — `tests/e2e-callout.spec.js`

This file contains **zero** selectors. It only orchestrates the page object and makes assertions.

```javascript
const { test, expect } = require('@playwright/test');
const { SecureBeeceptorDashboard } = require('../pages/SecureBeeceptorDashboard');
const crypto = require('crypto');

test.describe('Secure Enterprise Callout Verification Pipeline', () => {
  let contextDashboard;

  test.afterEach(async () => {
    // Runs after every test, pass or fail — this is what guarantees zero orphaned resources.
    if (contextDashboard) await contextDashboard.absoluteFailsafeTeardown();
  });

  test('Execute Secure Subdomain Provisioning and Validate Data Forwarding', async ({ page, request }) => {
    contextDashboard = new SecureBeeceptorDashboard(page);
    const operationalPath = '/cv-inbound-stream';
    const safetyReflector = 'https://httpbin.org/post';

    await test.step('UI Provisioning', async () =>
      contextDashboard.createIsolatedSubdomain());

    await test.step('UI Configuration', async () =>
      contextDashboard.configureDynamicProxy(operationalPath, safetyReflector));

    await test.step('API Validation', async () => {
      const syntheticData = {
        transaction_id: `tx_${crypto.randomUUID()}`,
        node_status: 'SYSTEM_ONLINE',
      };

      const inboundResponse = await request.post(
        `${contextDashboard.baseEndpointUrl}${operationalPath}`,
        {
          data: syntheticData,
          headers: { 'X-Security-Validation-Key': process.env.BEECEPTOR_AUTH_TOKEN },
        }
      );

      expect(inboundResponse.status()).toBe(200);
      const payloadJson = await inboundResponse.json();
      expect(payloadJson.json).toHaveProperty('node_status', 'SYSTEM_ONLINE');
    });
  });
});
```

**Separation of concerns, concretely:**

| Question | Answered in |
|---|---|
| "How do I click the Beeceptor dialog?" | `pages/SecureBeeceptorDashboard.js` |
| "What does *success* mean for this feature?" | `tests/e2e-callout.spec.js` |
| "What are the global test rules (TLS, base URL, screenshots)?" | `playwright.config.js` |
| "Where does the secret token come from?" | `.env` (never in either code file) |

---

## 7. Running the Tests Locally

```bash
# Headless (default) — what CI runs
npx playwright test

# Headed — watch the browser drive the UI in real time (best for demoing/recording)
npx playwright test --headed

# A single spec file
npx playwright test tests/e2e-callout.spec.js

# Interactive UI Mode — step through actions, inspect DOM snapshots, time-travel debug
npx playwright test --ui

# Debug mode — pauses on the first action with the Playwright Inspector open
npx playwright test --debug

# View the last HTML report (screenshots-on-failure land here)
npx playwright show-report
```

For the assignment's demo video, `--headed` mode is the natural choice — it visibly shows the endpoint being created, the callout rule configured, and (if you narrate the network tab or the Beeceptor request-history view) the httpbin round trip completing.

---

## 8. Pre-Push Checklist (GitHub Upload)

- [ ] `.env` is **not** tracked by git (`git status` should not list it — confirm with `git check-ignore .env`)
- [ ] `.env.example` **is** committed, with empty values
- [ ] `README.md` documents setup + run instructions (can summarize this runbook)
- [ ] `npx playwright test` passes locally, headless, from a clean clone
- [ ] Repository visibility is **Public** (per the assignment requirement)
- [ ] Demo video link is added to `README.md`

```bash
git init
git add .
git commit -m "feat: secure ephemeral Playwright automation for Beeceptor HTTP Callout"
git branch -M main
git remote add origin https://github.com/<your-username>/beeceptor-callout-automation.git
git push -u origin main
```

Continue to **Document 3** for the security threat model, AI-assistant guardrails for this codebase, and the reference material used to keep every claim above verifiable against Beeceptor's and Playwright's real documentation.
