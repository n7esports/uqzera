'use client';

import dynamic from 'next/dynamic';

export const DeferredPrivateNotesView = dynamic(
  () => import('./PrivateNotesView'),
  {
    ssr: false,
    loading: () => (
      <div className="p-4 text-xs opacity-70">Loading private notes...</div>
    ),
  }
);

export const DeferredChatInfoModal = dynamic(
  () => import('./ChatInfoModal'),
  {
    ssr: false,
    loading: () => null,
  }
);

export const DeferredAddContactModal = dynamic(
  () => import('../modals/AddContactModal'),
  { ssr: false, loading: () => null }
);

export const DeferredMyIdentityModal = dynamic(
  () => import('../modals/MyIdentityModal').then((m) => m.MyIdentityModal),
  { ssr: false, loading: () => null }
);

export const DeferredVerifyKeyModal = dynamic(
  () => import('../modals/VerifyKeyModal'),
  { ssr: false, loading: () => null }
);
