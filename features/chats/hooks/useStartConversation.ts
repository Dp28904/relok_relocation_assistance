"use client";

import { useRouter } from 'next/navigation';
import { startConversation } from '@/actions/messaging.actions';
import { useAction } from '@/hooks/useServerData';

/**
 * Opens (or creates) a chat with a listing's owner or a person, then
 * navigates to it. Shared by listing cards, roommate cards and profiles.
 */
export function useStartConversation() {
  const router = useRouter();
  const action = useAction(startConversation);

  const start = async (target: { listingId?: string; userId?: string }) => {
    const res = await action.run(target);
    if (res.success) router.push(`/chats?c=${res.data.conversationId}`);
    return res;
  };

  return { start, isStarting: action.isPending, error: action.error };
}
