import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { baseThemes } from '@groupi/shared/design/themes';
import { generateCompleteCustomThemeCSS } from '../../../lib/theme-css';

const bundledCSS = readFileSync(
  new URL('../../../styles/_generated-tokens.css', import.meta.url),
  'utf8'
);

const pairs = [
  ['background', 'foreground'],
  ['card', 'card-foreground'],
  ['popover', 'popover-foreground'],
  ['muted', 'muted-foreground'],
  ['primary', 'primary-foreground'],
  ['secondary', 'secondary-foreground'],
  ['accent', 'accent-foreground'],
  ['destructive', 'destructive-foreground'],
  ...[
    'primary',
    'secondary',
    'tertiary',
    'muted',
    'heading',
    'body',
    'caption',
  ].map(role => ['bg-page', `text-${role}`]),
  ['bg-surface', 'text-on-surface'],
  ['brand-primary', 'text-on-primary'],
  ['bg-error', 'text-on-error'],
];

const overrides = {
  background: {
    page: '#111',
    surface: '#fff',
    elevated: '#111',
    sunken: '#fff',
  },
  brand: { primary: '#ef4444' },
  status: { error: '#ffeedd' },
  text: { primary: '#777', muted: '#777' },
};

for (const { name, className, css } of [
  ...baseThemes.map(theme => ({
    name: theme.id,
    className: `theme-${theme.id}`,
    css: bundledCSS,
  })),
  {
    name: 'custom contrasting surfaces',
    className: 'theme-custom-test',
    css: generateCompleteCustomThemeCSS('test', baseThemes[0], overrides),
  },
]) {
  test(`normal text meets AA contrast for ${name}`, async ({ page }) => {
    await page.setContent(`
      <html class="${className}" lang="en">
        <head><title>Theme contrast</title><style>${css}</style></head>
        <body style="background: var(--background); font-size: 16px">
          ${pairs
            .map(
              ([fill, text]) => `
            <p style="background: var(--${fill}); color: var(--${text})">
              ${fill} with ${text}
            </p>
          `
            )
            .join('')}
        </body>
      </html>
    `);

    const result = await new AxeBuilder({ page })
      .withRules(['color-contrast'])
      .analyze();
    expect([...result.violations, ...result.incomplete]).toEqual([]);
  });
}
