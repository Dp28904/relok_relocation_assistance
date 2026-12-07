import { describe, expect, it } from 'vitest';
import { hasContactDetails, maskContacts } from '@/lib/contact-filter';
import cases from './fixtures-contact.json';

// The same examples run against the database rules in supabase/tests/chat_filter_test.sql.
describe('chat contact filter (step 1.3)', () => {
  it.each(cases as [string, string][])('%s', (input, expected) => {
    expect(maskContacts(input)).toBe(expected);
    expect(hasContactDetails(input)).toBe(input !== expected);
  });
});
