import { describe, expect, it } from 'vitest';
import { SafePath } from '@/lib/validators/common';

describe('post-login return path', () => {
  it('accepts same-site paths with a query string', () => {
    expect(SafePath.safeParse('/rooms/abc-123').success).toBe(true);
    expect(SafePath.safeParse('/rooms/abc?x=1&y=2').success).toBe(true);
  });

  it('blocks open redirects', () => {
    for (const bad of ['//evil.com', 'https://evil.com', '/\\evil.com', 'javascript:alert(1)', '/a b', '/<script>']) {
      expect(SafePath.safeParse(bad).success, bad).toBe(false);
    }
  });
});
