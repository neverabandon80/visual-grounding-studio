// End-to-end tests of the built screen at the port root ("root") and under the reverse proxy stand-in
// e2e/proxy-mock.mjs ("proxy"). Run `pnpm e2e` (it builds first). System Chrome.
import { defineConfig } from "@playwright/test"

const APP = 18390
const PROXY = 18399

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: { channel: "chrome" },
  projects: [
    { name: "root", use: { baseURL: `http://127.0.0.1:${APP}/` } },
    { name: "proxy", use: { baseURL: `http://127.0.0.1:${PROXY}/visualgrounding/` } },
  ],
  webServer: [
    {
      command: `uv run --project ../backend python -I e2e/app_server.py ${APP} dist`,
      port: APP,
      reuseExistingServer: false,
    },
    {
      command: `node e2e/proxy-mock.mjs ${PROXY} ${APP}`,
      port: PROXY,
      reuseExistingServer: false,
    },
  ],
})
