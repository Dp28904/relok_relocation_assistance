// The dialogs show friendlier reasons than the database enum `report_reason`
// ('Spam' | 'Fake Listing' | 'Inappropriate Content' | 'Scam' | 'Harassment' | 'Other').
// This maps them, keeping the user's wording in the description when it
// doesn't match an enum value exactly.

type DbReason = 'Spam' | 'Fake Listing' | 'Inappropriate Content' | 'Scam' | 'Harassment' | 'Other';

const MAP: Record<string, DbReason> = {
  Spam: 'Spam',
  'Duplicate Listing': 'Spam',
  'Fake Listing': 'Fake Listing',
  'Fake Profile': 'Fake Listing',
  'Wrong Information': 'Fake Listing',
  'Fraud / Scam': 'Scam',
  Scam: 'Scam',
  Harassment: 'Harassment',
  'Offensive Content': 'Inappropriate Content',
  'Inappropriate Behaviour': 'Inappropriate Content',
  'Already Rented': 'Other',
  Other: 'Other',
};

export function toReportInput(
  targetType: 'listing' | 'user',
  targetId: string,
  uiReason: string,
  comments: string
) {
  const reason = MAP[uiReason] ?? 'Other';
  const prefix = reason === uiReason ? '' : `[${uiReason}] `;
  const description = `${prefix}${comments.trim()}`.trim().slice(0, 1000) || undefined;
  return { targetType, targetId, reason, description };
}
