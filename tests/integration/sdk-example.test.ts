import { expect, it, vi } from 'vitest';
import { createPublicReader } from '../../packages/runtime-adapter/examples/public-read.js';

it('the documented public read reaches its handler once and an undeclared write never enters', async () => {
  const read = vi.fn(() => 100);
  const site = createPublicReader('https://buyer.example', read);
  expect(await site.invoke('read_quantity', {})).toEqual({
    status: 'succeeded',
    result: { quantity: 100 },
  });
  expect((await site.invoke('submit_demo_order', {})).status).toBe('denied');
  expect(read).toHaveBeenCalledTimes(1);
});
