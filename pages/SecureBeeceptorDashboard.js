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
      endpointNameInput: '#channel',
      createEndpointButton: 'button:has-text("Create Mock Server")',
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
    await this.page.goto(this.dashboardUrl);

    // Handle optional onboarding modal/banner if present
    const skipButton = this.page.locator('button:has-text("I\'ll explore myself!")');
    if (await skipButton.isVisible().catch(() => false)) {
      await skipButton.click().catch(() => {});
    }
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
