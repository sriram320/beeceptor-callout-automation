const { test, expect } = require('@playwright/test');
const { SecureBeeceptorDashboard } = require('../pages/SecureBeeceptorDashboard');
const crypto = require('crypto');

test.describe('Secure Enterprise Callout Verification Pipeline', () => {
  // Give it 60 seconds since Beeceptor UI load can be slow and we wait for hydration
  test.setTimeout(60000);
  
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
