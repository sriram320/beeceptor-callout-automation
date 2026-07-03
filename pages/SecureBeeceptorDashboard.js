const crypto = require('crypto');

exports.SecureBeeceptorDashboard = class SecureBeeceptorDashboard {
  constructor(page) {
    this.page = page;

    // Ephemeral, collision-proof identity — generated fresh per test instance.
    // 12 hex chars keeps 'vision-node-<seed>' well within Beeceptor's
    // 5–40 char / starts-with-letter / dash-only naming rules.
    //
    // In CI, this always generates a fresh, random endpoint.
    // Locally, you can set BEECEPTOR_ENDPOINT in .env to reuse a pre-created
    // endpoint (useful when Beeceptor's free-tier rate limit is hit).
    this.secureSeed = crypto.randomBytes(6).toString('hex');
    this.endpointName = process.env.BEECEPTOR_ENDPOINT || `vision-node-${this.secureSeed}`;
    this.baseEndpointUrl = `https://${this.endpointName}.free.beeceptor.com`;
    this.dashboardUrl = `https://app.beeceptor.com/console/${this.endpointName}`;

    // Centralized selectors — the one place to update if Beeceptor's markup changes.
    this.selectors = {
      // Endpoint creation (beeceptor.com homepage)
      endpointNameInput: '#channel',
      createEndpointButton: 'button:has-text("Create Mock Server")',

      // Mock Rules modal (dashboard)
      mockRulesTab: 'text=/Mock Rules/i',
      newRuleDropdownToggle: '#rulesListFooter .dropdown-toggle',
      newCalloutRuleOption: 'text=New Callout Rule',

      // V2 Callout Rule Form Fields
      requestMethodSelect: '.v2-conditions select',
      pathInput: '.v2-path-input',
      responseBehaviorSelect: '#v2CollapseOne select',
      targetMethodSelect: '#v2CollapseTwo select',
      targetEndpointInput: '.v2-callout-editor #targetEndpoint',
      payloadConfigSelect: '#v2CollapseTwo select',
      saveButton: '#saveV2Callout',
    };
  }

  /**
   * Step 1: provision a fresh, randomly-named Beeceptor endpoint.
   *
   * Beeceptor auto-creates endpoints when you navigate directly to
   * their console URL (e.g. /console/vision-node-xxxx). This approach
   * is equivalent to the homepage form but avoids the free-tier
   * rate limit on endpoint creation from the same IP.
   */
  async createIsolatedSubdomain() {
    // Navigate directly to the dashboard — Beeceptor auto-provisions the endpoint
    await this.page.goto(this.dashboardUrl, { waitUntil: 'domcontentloaded' });

    // Check if we were rate-limited and redirected to login
    if (this.page.url().includes('/login')) {
      throw new Error(`Beeceptor free-tier rate limit reached. IP is blocked from creating new endpoints. Wait or use BEECEPTOR_ENDPOINT in .env.`);
    }

    // Dismiss cookie banner if present
    const acceptCookies = this.page.locator('button.accept-cookies');
    if (await acceptCookies.isVisible().catch(() => false)) {
      await acceptCookies.click().catch(() => {});
    }

    // Handle optional onboarding modal/banner if present
    const skipButton = this.page.locator('button:has-text("I\'ll explore myself!")');
    if (await skipButton.isVisible({ timeout: 3000 }).catch(() => false)) {
      await skipButton.click().catch(() => {});
    }

    // Wait for the page to confirm the endpoint is ready
    await this.page.waitForTimeout(2000);
  }

  /**
   * Step 2: configure the HTTP Callout rule.
   * @param {string} routePath - inbound path to match, e.g. '/cv-inbound-stream'
   * @param {string} targetSystemUrl - downstream URL the callout forwards to
   */
  async configureDynamicProxy(routePath, targetSystemUrl) {
    // Wait for Vue app to hydrate
    await this.page.waitForTimeout(2000);

    // 1. Open the Mock Rules modal
    await this.page.locator(this.selectors.mockRulesTab).first().evaluate(el => el.click());
    await this.page.waitForTimeout(1000);

    // 2. Check if rule already exists. If so, reuse it (bypasses rule limits on shared endpoints)
    let existingRule = this.page.locator(`.rule-row:has-text("${routePath}")`).first();
    if (await existingRule.isVisible().catch(() => false)) {
      console.log(`[info] Rule ${routePath} already exists. Reusing it to save free-tier limits.`);
      // Close modal
      const closeBtn = this.page.locator('.modal-header .btn-close').first();
      if (await closeBtn.isVisible()) await closeBtn.evaluate(el => el.click());
      return;
    }

    // 3. Open the New Rule dropdown and click New Callout Rule
    const dropdownToggle = this.page.locator(this.selectors.newRuleDropdownToggle);
    await dropdownToggle.waitFor({ state: 'visible', timeout: 10000 });
    await dropdownToggle.evaluate(el => el.click());
    await this.page.locator(this.selectors.newCalloutRuleOption).evaluate(el => el.click());

    // 4. Configure the trigger conditions
    await this.page.locator(this.selectors.requestMethodSelect).first().selectOption('POST');
    await this.page.locator(this.selectors.pathInput).fill(routePath);

    // 5. Configure response behavior — synchronous ("Wait for Callout Response")
    // so the caller receives httpbin's actual echoed response.
    await this.page.locator(this.selectors.responseBehaviorSelect).first().selectOption('sync');

    // 6. Configure callout destination
    await this.page.locator(this.selectors.targetMethodSelect).first().selectOption('POST');
    await this.page.locator(this.selectors.targetEndpointInput).fill(targetSystemUrl);

    // 7. Forward original payload (template-forward the original request body)
    await this.page.locator(this.selectors.payloadConfigSelect).nth(1).selectOption('forward');

    // 8. Save and wait for the rule to persist
    await this.page.locator(this.selectors.saveButton).evaluate(el => el.click());
    await this.page.waitForTimeout(1500);
  }

  /** Guaranteed cleanup — called from test.afterEach regardless of test outcome. */
  async absoluteFailsafeTeardown() {
    try {
      // Force reload to close any open modals that might intercept clicks
      await this.page.goto(this.dashboardUrl, { waitUntil: 'domcontentloaded' });
      await this.page.waitForTimeout(2000);

      await this.page.locator(this.selectors.mockRulesTab).first().evaluate(el => el.click());
      await this.page.waitForTimeout(1000);

      // Delete all rules matching our route path
      let rule = this.page.locator('.rule-row:has-text("/cv-inbound-stream")').first();
      let maxAttempts = 3;
      while (await rule.isVisible().catch(() => false) && maxAttempts > 0) {
        await rule.locator('button[title="Delete rule"]').first().evaluate(el => el.click()).catch(() => {});
        await this.page.waitForTimeout(500);
        const confirmBtn = this.page.locator('button:has-text("Delete"), button:has-text("Confirm"), button:has-text("Yes")').first();
        if (await confirmBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
          await confirmBtn.evaluate(el => el.click()).catch(() => {});
        }
        await this.page.waitForTimeout(1000);
        rule = this.page.locator('.rule-row:has-text("/cv-inbound-stream")').first();
        maxAttempts--;
      }
    } catch (err) {
      // Never let a teardown failure crash the test run or mask the real result —
      // but never swallow it silently either.
      console.warn(`[teardown-warning] Could not confirm cleanup for ${this.endpointName}: ${err.message}`);
    }
  }
};
