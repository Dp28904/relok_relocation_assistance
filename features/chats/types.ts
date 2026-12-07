export interface ChatMessage {
  id: string;
  mine: boolean;
  text: string;
  createdAt: string;
  /** "sending" and "failed" only exist on this device, before the server has the message. */
  state: 'sent' | 'sending' | 'failed';
  read: boolean;
  /** Relok hid contact details in this message (migration 030). */
  masked?: boolean;
}

export interface ChatPartner {
  userId: string;
  profileId: string;
  name: string;
  avatarUrl: string | null;
  occupation: string | null;
  city: string | null;
}

export interface ChatListing {
  id: string;
  title: string;
  rent: number;
  locality: string | null;
}

export interface ChatThread {
  id: string;
  partner: ChatPartner;
  listing: ChatListing | null;
  messages: ChatMessage[];
  lastAt: string | null;
}

export const MAX_MESSAGE_LENGTH = 2000;
