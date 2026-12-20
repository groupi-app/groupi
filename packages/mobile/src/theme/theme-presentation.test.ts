vi.unmock('@groupi/shared/design/themes');
import { describe, expect, it, vi } from 'vitest';
import {
  baseThemeRegistry,
  resolveThemePresentation,
} from '@groupi/shared/design/themes';
vi.mock('uniwind', () => ({
  Uniwind: { setTheme: vi.fn(), updateCSSVariables: vi.fn() },
}));
import { tokensToCssVars } from './theme-provider';

describe('native theme presentation adapter', () => {
  it('keeps custom backgrounds and exposes readable text on each surface', () => {
    const vars = tokensToCssVars(baseThemeRegistry['groupi-light'], {
      background: {
        page: '#111',
        surface: '#fff',
        elevated: '#111',
        sunken: '#fff',
      },
      text: { primary: '#777', muted: '#777' },
    });
    expect(vars['--color-background']).toBe('#111');
    expect(vars['--color-card']).toBe('#fff');
    expect(vars['--color-popover']).toBe('#111');
    expect(vars['--color-muted']).toBe('#fff');
    expect(vars['--color-foreground']).toBe('#ffffff');
    expect(vars['--color-card-foreground']).toBe('#000000');
    expect(vars['--color-popover-foreground']).toBe('#ffffff');
    expect(vars['--color-muted-foreground']).toBe('#ffffff');
    expect(vars['--color-sunken-foreground']).toBe('#000000');
  });
  it('keeps muted text readable on a dark card and on a light sunken fill', () => {
    const vars = tokensToCssVars(baseThemeRegistry['groupi-dark'], {
      background: { page: '#000', surface: '#000', sunken: '#fff' },
      text: { muted: '#777' },
    });
    expect(vars['--color-card']).toBe('#000');
    expect(vars['--color-muted']).toBe('#fff');
    expect(vars['--color-card-muted-foreground']).toBe('#777');
    expect(vars['--color-muted-foreground']).toBe('#777');
    expect(vars['--color-sunken-foreground']).toBe('#000000');
  });
  for (const base of Object.values(baseThemeRegistry)) {
    it(`maps derived action states and white edges for ${base.id}`, () => {
      const overrides = {
        brand: { primary: '#f8e9af' },
        status: { error: '#ffeedd' },
      };
      const resolved = resolveThemePresentation(base, overrides);
      const vars = tokensToCssVars(base, overrides);
      expect(vars['--color-sticker-edge']).toBe('hsl(0, 0%, 100%)');
      for (const [name, action] of Object.entries(resolved.actions)) {
        expect(vars[`--color-${name}`]).toBe(action.compositedFill);
        expect(vars[`--color-${name}-foreground`]).toBe(action.foreground);
        expect(vars[`--color-${name}-pressed`]).toBe(action.pressed);
      }
      expect(vars['--color-destructive-foreground']).toBe('#000000');
    });
  }
});
