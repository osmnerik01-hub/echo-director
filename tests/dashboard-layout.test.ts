import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import postcss from 'postcss';

const css = postcss.parse(readFileSync(new URL('../src/dashboard.css', import.meta.url), 'utf8'));

// Resolve declarations in source order, including the responsive overrides.
function styles(selector: string, width: number) {
  const result: Record<string, string> = {};
  css.walkRules(selector, rule => {
    let parent = rule.parent;
    while (parent && parent.type !== 'root') {
      if (parent.type === 'atrule') {
        const query = parent as postcss.AtRule;
        if (query.name === 'media') {
          const match = query.params.match(/^\((min|max)-width:(\d+)px\)$/);
          if (!match || (match[1] === 'min' ? width < +match[2] : width > +match[2])) return;
        }
      }
      parent = parent.parent;
    }
    rule.walkDecls(declaration => { result[declaration.prop] = declaration.value; });
  });
  return result;
}

describe('Director dashboard layout', () => {
  it.each([850, 1000, 1440, 1920])('lets header controls wrap without a fixed height at %ipx', width => {
    const header = styles('.director-dashboard .one-header', width);
    expect(header['flex-wrap']).toBe('wrap');
    expect(header.height).toBe('auto');
    expect(header['min-height']).toBe('108px');
  });

  it('keeps content from expanding the wide-screen columns', () => {
    expect(styles('.dashboard-grid', 1920)['grid-template-columns'])
      .toBe('minmax(0,1.05fr) minmax(0,1fr) minmax(0,.85fr)');
    expect(styles('.dashboard-grid', 1440)['grid-template-columns'])
      .toBe('minmax(0,1fr) minmax(0,1fr)');
    expect(styles('.dashboard-grid', 800)['grid-template-columns']).toBe('minmax(0,1fr)');
  });
});
