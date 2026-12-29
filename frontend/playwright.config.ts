import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { defineConfig } from '@playwright/test'

// Always a fresh temporary folder: these tests must never see real data.
process.env.ORBIT_E2E_DATA ??= mkdtempSync(join(tmpdir(), 'orbit-e2e-'))
const port = 8798

export default defineConfig({
  testDir: 'tests/e2e',
  workers: 3,
  fullyParallel: true,
  timeout: 30_000,
  use: { baseURL: `http://localhost:${port}`, channel: 'chrome', trace: 'off' },
  // The assistant's tests give Orbit a stand-in model that can hang, so nothing runs beside them.
  projects: [
    { name: 'workspace', testIgnore: ['assistant.spec.ts', 'accessibility.spec.ts'] },
    { name: 'assistant', testMatch: 'assistant.spec.ts', dependencies: ['workspace'] },
    // Fills every screen, which tests that count on empty ones would notice.
    { name: 'accessibility', testMatch: 'accessibility.spec.ts', dependencies: ['assistant'] },
  ],
  webServer: {
    command: '.venv/bin/python -m app.cli serve',
    cwd: '../backend',
    url: `http://localhost:${port}/api/v1/health`,
    env: {
      ORBIT_PORT: String(port),
      ORBIT_DATA_DIR: process.env.ORBIT_E2E_DATA,
      // Nothing answers here, so a real model on this computer can't change the outcome.
      ORBIT_OLLAMA_URL: 'http://127.0.0.1:9',
    },
    reuseExistingServer: false,
  },
})
