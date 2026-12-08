import { describe, expect, it } from 'vitest';
import { NO_CONTACTS_MESSAGE } from '@/lib/validators/common';
import { PropertySchema, ProfileUpdateSchema } from '@/lib/validators/schemas';
import { ListingDetailsSchema } from '@/lib/validators/listing-details';

// Migration 048: listing and profile text must not carry contact details. The app refuses them with a clear
// message; the database hides them for direct API calls.
const title = PropertySchema.shape.title;
const description = PropertySchema.shape.description;

const firstMessage = (r: { success: boolean; error?: { issues: { message: string }[] } }) => r.error?.issues[0]?.message;

describe('listing text refuses contact details', () => {
  it.each([
    'Call 9876543210',
    'Ring +91 98765-43210 after 6',
    'Mail owner@example.com',
    'WhatsApp wa.me/919876543210',
    'nine eight seven six five four three two one zero',
  ])('refuses %s', (text) => {
    const r = description.safeParse(text);
    expect(r.success).toBe(false);
    expect(firstMessage(r)).toBe(NO_CONTACTS_MESSAGE);
  });

  it.each(['2BHK near Infocity, rent 12000, deposit 15000', 'Sector 21, plot 1234, available 01-01-2027', '₹12,000 / month'])(
    'keeps ordinary text: %s',
    (text) => {
      expect(description.safeParse(text).success).toBe(true);
      expect(title.safeParse(text).success).toBe(true);
    },
  );

  it('refuses a number in the title', () => {
    expect(title.safeParse('Flat for rent 9876543210').success).toBe(false);
  });

  it('refuses contact details in the free-text notes of the details', () => {
    expect(ListingDetailsSchema.safeParse({ landlordNote: 'Call me on 9876543210' }).success).toBe(false);
    expect(ListingDetailsSchema.safeParse({ servicesNote: 'Tiffin: tiffin@example.com' }).success).toBe(false);
    expect(ListingDetailsSchema.safeParse({ floor: '9876543210' }).success).toBe(false);
    expect(ListingDetailsSchema.safeParse({ landlordNote: 'Friendly, fixes things fast', floor: '3rd' }).success).toBe(true);
  });
});

describe('profile text refuses contact details', () => {
  it('refuses a number in the bio or occupation', () => {
    expect(ProfileUpdateSchema.safeParse({ bio: 'Text me 9876543210' }).success).toBe(false);
    expect(ProfileUpdateSchema.safeParse({ occupation: 'Broker, 9123456789' }).success).toBe(false);
  });
  it('keeps an ordinary profile', () => {
    expect(ProfileUpdateSchema.safeParse({ full_name: 'Asha Patel', bio: 'Engineer at GIFT City, vegetarian', occupation: 'Engineer' }).success).toBe(true);
  });
});
