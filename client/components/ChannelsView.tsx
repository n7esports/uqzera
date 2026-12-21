"use client";

import { useCallback } from "react";
import { Plus, Radio } from "lucide-react";
import { useChatStore } from "../store/useChatStore";
import type { Channel } from "../types";

export function ChannelsView() {
  const channels = useChatStore((s) => s.channels);
  const addChannel = useChatStore((s) => s.addChannel);
  const showToast = useChatStore((s) => s.showToast);

  const handleCreate = useCallback(() => {
    const name = prompt("Channel name (e.g. #ops)");
    if (!name) return;
    const ch: Channel = {
      id: crypto.randomUUID(),
      name,
      icon: "hub",
      memberCount: 1,
      category: "private",
      lastActivity: new Date().toISOString(),
      lastSnippet: "Channel created",
      verified: false,
      idHash: "0x00",
      broadcastOnly: false,
      ephemeralHours: 24,
      broadcasts: [],
    };
    addChannel(ch);
    showToast({
      id: crypto.randomUUID(),
      message: `Joined ${name}`,
      type: "success",
    });
  }, [addChannel, showToast]);

  return (
    <div className="flex h-full w-full flex-col bg-[#0A0D14] p-6">
      <div className="mb-8 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-[#F3F4F6]">Channels</h1>
          <p className="mt-1 text-xs text-[#9CA3AF]">Encrypted broadcast networks</p>
        </div>
        <button
          type="button"
          onClick={handleCreate}
          className="flex items-center gap-2 rounded-xl bg-[#10B981] px-4 py-2 text-sm font-semibold text-[#080C14] transition hover:bg-[#34D399]"
        >
          <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          Create Channel
        </button>
      </div>

      {channels.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/[0.08] bg-[#121824] text-[#10B981]">
            <Radio className="h-7 w-7" strokeWidth={1.6} aria-hidden="true" />
          </div>
          <p className="text-base font-semibold text-[#F3F4F6]">No active channels</p>
          <p className="mt-2 max-w-xs text-sm text-[#9CA3AF]">
            Join or create a channel to begin broadcasting end-to-end encrypted updates.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {channels.map((ch) => (
            <div
              key={ch.id}
              className="rounded-2xl border border-white/[0.08] bg-[#121824] p-4 transition hover:border-[#10B981]/30"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-[#080C14] text-[#10B981]">
                  <Radio className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#F3F4F6]">{ch.name}</h3>
                  <p className="font-mono text-[11px] uppercase tracking-wider text-[#9CA3AF]">
                    {ch.category}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default ChannelsView;
