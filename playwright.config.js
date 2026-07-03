const { defineConfig } = require('@playwright/test');
require('dotenv').config();

module.exports = defineConfig({
  testDir: './tests',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,          
  reporter: process.env.CI ? 'html' : 'list',
  use: {
    baseURL: 'https://beeceptor.com',
    ignoreHTTPSErrors: false,                
    screenshot: 'only-on-failure',
    trace: 'on-first-retry',
  },
});
