#!/usr/bin/env bash
# Installs Playwright's Chromium for the E2E and Lighthouse steps. A package-mirror outage on
# GitHub's side should not fail the run.
#
# 2026-11-11 (run 43055905973): `playwright install --with-deps` spent 10 minutes failing to resolve
# Ubuntu's package servers and turned a scheduled run red, which skipped the deploy. The
# ubuntu-latest image already has every shared library Chromium needs. apt was only adding fonts
# (CJK, Thai, unifont, X11) that no test uses. So:
#   1. browser: Playwright's own download, retried (the workflow caches it per Playwright version,
#      so usually nothing downloads);
#   2. system packages: best effort with a time limit. A failure is a warning, not a red run;
#   3. launch check: start Chromium and render a page. That is the real requirement. If a library
#      really is missing, this step fails with a clear message.
# Run from the repo root.
set -euo pipefail
cd apps/web

pw() { corepack pnpm exec playwright "$@"; }

for attempt in 1 2 3; do
  if pw install chromium; then break; fi
  if [[ $attempt == 3 ]]; then
    echo "::error title=Playwright::Chromium download failed 3 times (Playwright's CDN unreachable?)"
    exit 1
  fi
  echo "Chromium download failed (attempt $attempt), retrying in $((attempt * 20)) s"
  sleep $((attempt * 20))
done

if ! timeout --kill-after=15 300 corepack pnpm exec playwright install-deps chromium; then
  echo "::warning title=Playwright system packages::apt couldn't install Playwright's extra packages (package mirror unreachable?). Continuing with the runner image's libraries; the launch check below decides."
fi

node -e '
const { chromium } = require("@playwright/test");
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setContent("<p>RailRouter</p>");
  if ((await page.textContent("p")) !== "RailRouter") throw new Error("page did not render");
  await browser.close();
  console.log("Chromium launch check passed");
})().catch((err) => {
  console.log("::error title=Playwright::Chromium cannot start on this runner: " + String(err.message).split("\n")[0]);
  console.error(err);
  process.exit(1);
});
'
