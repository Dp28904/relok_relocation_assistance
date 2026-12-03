'use server'

import { z } from 'zod'
import { defineAction } from '@/lib/server/action'
import { Id } from '@/lib/validators/common'

/**
 * Find or create a 1:1 conversation. 1 round trip (SQL function
 * start_conversation, migration 013), which also checks blocks, inactive
 * users, self-messaging and listing availability, and prevents duplicates
 * on double click.
 *
 * Pass listingId to message a listing's owner, or userId to message a person.
 *
 * Sending messages and marking them read happen from the browser straight to
 * Supabase (features/chats/hooks/useChatState.ts): RLS enforces access, and it
 * saves a hop through this server on the most frequent chat operations.
 */
export const startConversation = defineAction(
  {
    name: 'startConversation',
    input: z
      .object({ listingId: Id.optional(), userId: Id.optional() })
      .refine((d) => d.listingId || d.userId, 'Choose a listing or a person to message'),
  },
  async ({ listingId, userId }, { db }) => {
    const { data, error } = await db.rpc('start_conversation', {
      other_user_id: userId,
      listing_id: listingId,
    })
    if (error) throw error
    return { conversationId: data as string }
  }
)
