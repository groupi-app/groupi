import { expect, it } from 'vitest';
import { onCreate } from '../auth';

it('exports object arguments for the Better Auth create trigger', () => {
  const exportArgs: () => string = Reflect.get(onCreate, 'exportArgs');
  expect(JSON.parse(exportArgs())).toMatchObject({ type: 'object' });
});
