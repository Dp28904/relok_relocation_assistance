// Answers shown on /help. Plain text on purpose: easy to translate into Gujarati and Hindi later.

export interface FaqGroup {
  title: string;
  items: { q: string; a: string }[];
}

export const FAQ: FaqGroup[] = [
  {
    title: 'Finding a room or a roommate',
    items: [
      { q: 'Is Relok free?', a: 'Yes for people looking for a room or a roommate: browsing and messaging cost nothing, and Relok never asks you to pay to see a listing or to message someone. Owners pay a small fee to keep a listing live after their first free one.' },
      { q: 'Which cities does Relok cover?', a: 'Gandhinagar, across all 30 sectors and the areas around it. Ahmedabad is coming soon, and we will add more cities once Gandhinagar works well.' },
      { q: 'How do Matches work?', a: 'Fill in your budget, habits and house rules. Relok ranks people whose answers fit yours best, and tells you why.' },
      { q: 'How do I contact an owner?', a: 'Open the listing and tap Message. Chats happen inside Relok, so you do not have to share your phone number.' },
      { q: 'What does "Who lives here" show?', a: 'Only people who live there, are on Relok, were confirmed by the owner and chose to be shown. You see a first name and a job, nothing else.' },
    ],
  },
  {
    title: 'Staying safe',
    items: [
      { q: 'Should I pay a deposit before seeing the place?', a: 'No. Visit first, meet the owner or current tenants, and read the agreement before paying anything. Relok never collects deposits or rent.' },
      { q: 'How do I report a listing or a person?', a: 'Use the Report option on the listing or profile. Our team reads every report, and we email you the outcome.' },
      { q: 'Can I block someone?', a: 'Yes, from their profile or the chat. They cannot message you again. You can unblock from your profile settings.' },
    ],
  },
  {
    title: 'For owners',
    items: [
      { q: 'Why was my listing paused?', a: 'To keep Relok trustworthy, a listing that has not been confirmed for 30 days is paused. We email you a week earlier. Open My places and tap Renew listing to bring it back.' },
      { q: 'I found a tenant. What now?', a: 'Tap Mark as rented. The listing is hidden from search but kept on record. If the room becomes free again, tap Available again.' },
      { q: 'Who sees the rent and phone numbers I record for my tenants?', a: 'Only you. They are part of your private register in My places and never appear on the listing.' },
      { q: 'Does it cost anything to list my place?', a: 'Your first listing is free for 30 days. After that, and for every further listing, it is ₹49 for each 30 days it is live. You pay by UPI from My places, send us the 12-digit UTR your UPI app shows, and the listing goes live when we match the payment in our bank, usually within a day. Searching, messaging and listing the place you live in to find a flatmate are always free.' },
      { q: 'I paid but my listing is not live.', a: 'We match each payment by hand against our bank account, usually within a day. You will get an email when it is live. If it has been more than two days, write to us from the Contact page with your payment reference (it starts with RLK-) and the UTR.' },
      { q: 'Someone says they live at my place. What should I do?', a: 'Open My places. Confirm them if you recognise them, or decline. We also email you when someone sends a request.' },
    ],
  },
  {
    title: 'Your account',
    items: [
      { q: 'How do I change from tenant to owner?', a: 'Open Profile, then How you use Relok, and choose the type that fits. You can change it any time.' },
      { q: 'How do I download or delete my data?', a: 'Profile, then Notifications and your data. You can download everything we hold about you, or delete your account for good.' },
      { q: 'Which emails does Relok send?', a: 'New messages, requests to confirm where you live, reminders about your listings and the outcome of your reports. Turn them off in Profile settings.' },
      { q: 'My account was suspended.', a: 'Accounts are suspended when something breaks our rules. If you think it was a mistake, use the review form and a person will look at it.' },
    ],
  },
];
