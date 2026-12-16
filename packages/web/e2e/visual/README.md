# Advisory browser layout checks

The staging and manual workflow runs separate desktop Chromium, emulated
mobile Chrome, and emulated mobile Safari jobs. Each job uses the isolated
browser runner and produces a diagnostic-only receipt. Any change to promotion
requirements needs reviewed reliability evidence and an explicit policy change.
Native-device verification remains separate.

The baseline is visible content with no horizontal viewport overflow or clipping
by a hidden-overflow ancestor. Review changes to the measured controls and
baseline assertions with the code owner before merging. The checks stabilize
fonts, locale, time zone, color scheme, and reduced motion. They cover the
signed-out sign-in page and the Event wizard, Invite list editor, settings
navigation, and shared post using a synthetic identity and data. Geometry checks
cover the selected controls. Pixel-level styling changes and other UI regions
are outside their coverage.

The checks retain no screenshots, traces, video, DOM contents, or credential
exchange data. The signed-in checks begin measuring only after fixture
authentication and navigation to a selected surface.

Run the self-contained clipping regression using installed Playwright Chromium.

```sh
node --test packages/web/e2e/visual/check-clipping.mjs
```

On Linux with Docker, run the application comparisons through the isolated harness.

```sh
bash scripts/local-browser-proof/run.sh chromium normal visual
bash scripts/local-browser-proof/run.sh mobile-chrome normal visual
bash scripts/local-browser-proof/run.sh mobile-safari normal visual
```
