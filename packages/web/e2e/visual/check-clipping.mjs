import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from '@playwright/test';
import { measureClipping } from './clipping.ts';

test('detects text clipped inside a visible button at narrow width', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    await page.setContent('<button>Continue with email</button>');
    const button = page.getByRole('button');
    assert.deepEqual(await button.evaluate(measureClipping), {
      outsideViewport: false,
      clippedContent: false,
    });
    await page.addStyleTag({
      content: 'button { width: 35px; white-space: nowrap; overflow: hidden; }',
    });
    assert.equal(await button.isVisible(), true);
    assert.deepEqual(await button.evaluate(measureClipping), {
      outsideViewport: false,
      clippedContent: true,
    });
  } finally {
    await browser.close();
  }
});
