"use client";

import React from 'react';
import { blockUser } from '@/actions/moderation.actions';
import { useAction } from '@/hooks/useServerData';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';

/** Confirm blocking someone. Blocked people can't message you or start a chat. */
export function BlockDialog({
  open,
  onClose,
  userId,
  userName,
  onBlocked,
}: {
  open: boolean;
  onClose: () => void;
  userId?: string;
  userName: string;
  onBlocked?: () => void;
}) {
  const block = useAction(blockUser);

  const confirm = async () => {
    if (!userId) return;
    const res = await block.run({ userId });
    if (res.success) {
      onClose();
      onBlocked?.();
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Block ${userName}?`}
      footer={
        <>
          <Button variant="secondary" fullWidth={false} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" fullWidth={false} onClick={confirm} isLoading={block.isPending} disabled={!userId}>
            Block
          </Button>
        </>
      }
    >
      <ul className="list-disc space-y-1 pl-5 text-sm text-body">
        <li>They can&apos;t message you or start a new chat with you.</li>
        <li>They aren&apos;t told that you blocked them.</li>
        <li>If they did something wrong, also report them so our team can act.</li>
      </ul>
      {block.error && (
        <div className="mt-3">
          <FormAlert>{block.error}</FormAlert>
        </div>
      )}
    </Modal>
  );
}
