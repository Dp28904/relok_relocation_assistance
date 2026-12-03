import { describe, expect, it } from 'vitest';
import { escapeHtml, newMessageEmail } from '@/lib/email';

describe('message notification email', () => {
  it('escapes HTML in names and message text', () => {
    const mail = newMessageEmail({
      to: 'a@b.com',
      fromName: '<img src=x onerror=alert(1)>',
      excerpt: '<script>alert("x")</script> hi & bye',
      conversationId: 'c1',
    });
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).not.toContain('<img src=x');
    expect(mail.html).toContain('&lt;script&gt;');
    expect(escapeHtml(`"'&<>`)).toBe('&quot;&#39;&amp;&lt;&gt;');
  });
  it('shortens long messages and links to the conversation and the opt-out', () => {
    const mail = newMessageEmail({ to: 'a@b.com', fromName: 'Riya', excerpt: 'x'.repeat(500), conversationId: 'abc 1' });
    expect(mail.text.length).toBeLessThan(500);
    expect(mail.text).toContain('/chats?c=abc%201');
    expect(mail.text).toContain('/profile#notifications');
    expect(mail.subject).toBe('New message from Riya on Relok');
  });
});
