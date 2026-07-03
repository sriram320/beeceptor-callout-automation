# Secure Enterprise Callout Verification Pipeline
[![Playwright Tests](https://github.com/sriram320/beeceptor-callout-automation/actions/workflows/playwright.yml/badge.svg)](https://github.com/sriram320/beeceptor-callout-automation/actions/workflows/playwright.yml)

Automated end-to-end validation of Beeceptor's HTTP Callout Rule feature
Built with Playwright (Node.js), Page Object Model, and Secure Ephemeral Architecture

## Summary
This project automates Beeceptor's Proxy or Callout Rule feature end-to-end: it provisions an isolated mock endpoint, configures a callout rule that forwards incoming payloads to a downstream service, fires a real HTTP request against that endpoint, and asserts that the forwarded payload arrived intact — then tears everything down, unconditionally.
The POM + ephemeral design ensures that tests are maintainable and safe. This pipeline is suitable for QA engineers, test automation architects, and the Beeceptor team to use in CI/CD without the risk of collisions or orphaned resources.

## Architecture Highlights
- **Cryptographic ephemeral subdomains**: No hardcoded endpoints, preventing collisions.
- **Page Object Model**: All UI selectors centralized, making the automation resilient to markup changes.
- **Failsafe teardown (`test.afterEach`)**: Guarantees zero orphaned mock servers even if assertions fail.
- **Zero-knowledge secrets**: Tokens only exist in `.env`, which is never committed to Git.

## Prerequisites
- Node.js 18.x or later
- Beeceptor account (free tier sufficient)
- Git + GitHub account (for final upload)

## Setup Instructions
```bash
git clone https://github.com/sriram320/beeceptor-callout-automation.git
cd beeceptor-callout-automation
npm install
cp .env.example .env
# Edit .env and add your BEECEPTOR_AUTH_TOKEN
npx playwright install
npm test
```

## Running Tests
```bash
npm test                    # headless (default)
npm run test:headed         # watch browser in real time
npm run test:ui             # interactive UI mode
npm run test:debug          # debugger mode
```

## Project Structure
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

## Key Design Decisions
See our architecture documentation for detailed reasoning behind this implementation:
- [01-Project-Architecture-Blueprint.md](docs/01-Project-Architecture-Blueprint.md)
- [02-Implementation-Runbook.md](docs/02-Implementation-Runbook.md)
- [03-Security-AI-Guardrails.md](docs/03-Security-AI-Guardrails.md)

## Demo Video
A 2-3 minute demo video showing this automation in action is linked here: [YOUR VIDEO URL]

## Reference Material
- Beeceptor HTTP Callout docs: https://beeceptor.com/docs/proxy-rule-http-callout/
- Playwright docs: https://playwright.dev
- This project's architecture docs (the 3 markdown files in `docs/`)

## License & Attribution
MIT License
Prepared as a pre-screening assignment for Beeceptor
