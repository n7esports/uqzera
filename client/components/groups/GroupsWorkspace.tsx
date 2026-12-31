"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useChatStore, startChatServices } from "@/store/useChatStore";
import { useVaultStore } from "@/store/useVaultStore";
import { encodeBytes } from "@/lib/protocol";
import { formatShortKeyHash, validateGroupMemberKey } from "@/lib/groups";
import IconRail from "@/components/shell/IconRail";
import MobileBottomBar from "@/components/shell/MobileBottomBar";
import ChatView from "@/components/ChatView";

interface DraftMember {
  encryptionPubKey: string;
  signingPubKey?: string;
  alias?: string;
  shortHash: string;
}

export default function GroupsWorkspace() {
  const vaultReady = useVaultStore((s) => Boolean(s.vaultKey && s.identity));
  const identity = useVaultStore((s) => s.identity);
  const chats = useChatStore((s) => s.chats);
  const groups = useChatStore((s) => s.groups);
  const pendingGroupInvites = useChatStore((s) => s.pendingGroupInvites);
  const activeChatId = useChatStore((s) => s.activeChatId);
  const setActiveChat = useChatStore((s) => s.setActiveChat);
  const createGroup = useChatStore((s) => s.createGroup);
  const addGroupMembers = useChatStore((s) => s.addGroupMembers);
  const acceptGroupInvite = useChatStore((s) => s.acceptGroupInvite);
  const declineGroupInvite = useChatStore((s) => s.declineGroupInvite);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [keyInput, setKeyInput] = useState("");
  const [keyError, setKeyError] = useState<string | null>(null);
  const [draftMembers, setDraftMembers] = useState<DraftMember[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [showMembersDrawer, setShowMembersDrawer] = useState(false);
  const [addMemberInput, setAddMemberInput] = useState("");
  const [addMemberError, setAddMemberError] = useState<string | null>(null);

  useEffect(() => {
    if (vaultReady) {
      void startChatServices();
    }
  }, [vaultReady]);

  const ownEncPubKey = useMemo(
    () => (identity ? encodeBytes(identity.encryptionPublicKey).toLowerCase() : ""),
    [identity],
  );

  const directContacts = useMemo(
    () => chats.filter((c) => c.kind === "direct"),
    [chats],
  );

  const groupChats = useMemo(
    () =>
      chats
        .filter((c) => c.kind === "group")
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)),
    [chats],
  );

  const selectedGroupChat = useMemo(
    () => groupChats.find((c) => c.id === activeChatId) || null,
    [groupChats, activeChatId],
  );

  const selectedGroupMeta = useMemo(
    () =>
      selectedGroupChat
        ? groups.find((g) => g.groupId === selectedGroupChat.id) || null
        : null,
    [groups, selectedGroupChat],
  );

  const handleAddDraftKey = () => {
    setKeyError(null);
    const res = validateGroupMemberKey(
      keyInput,
      ownEncPubKey,
      draftMembers.map((m) => m.encryptionPubKey),
    );
    if (!res.ok) {
      setKeyError(res.error);
      return;
    }
    const existingContact = directContacts.find(
      (c) => c.recipientPubKey.toLowerCase() === res.encryptionPubKey,
    );
    setDraftMembers((prev) => [
      ...prev,
      {
        encryptionPubKey: res.encryptionPubKey,
        signingPubKey: res.signingPubKey ?? existingContact?.peerSigningPubKey,
        alias: existingContact?.alias,
        shortHash: res.shortHash,
      },
    ]);
    setKeyInput("");
  };

  const handlePickContact = (contactId: string) => {
    const contact = directContacts.find((c) => c.id === contactId);
    if (!contact) return;
    setKeyError(null);
    const res = validateGroupMemberKey(
      contact.recipientPubKey,
      ownEncPubKey,
      draftMembers.map((m) => m.encryptionPubKey),
    );
    if (!res.ok) {
      setKeyError(res.error);
      return;
    }
    setDraftMembers((prev) => [
      ...prev,
      {
        encryptionPubKey: res.encryptionPubKey,
        signingPubKey: contact.peerSigningPubKey,
        alias: contact.alias,
        shortHash: res.shortHash,
      },
    ]);
  };

  const handleRemoveDraftMember = (pubKey: string) => {
    setDraftMembers((prev) =>
      prev.filter((m) => m.encryptionPubKey !== pubKey),
    );
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!groupName.trim()) {
      setSubmitError("Group name is required.");
      return;
    }
    if (draftMembers.length === 0) {
      setSubmitError("Add at least one member public key.");
      return;
    }
    setIsSubmitting(true);
    try {
      const created = await createGroup(groupName.trim(), draftMembers);
      setGroupName("");
      setKeyInput("");
      setDraftMembers([]);
      setShowCreateForm(false);
      setActiveChat(created.id);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Failed to create group.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAddMemberToExistingGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGroupMeta) return;
    setAddMemberError(null);
    const res = validateGroupMemberKey(
      addMemberInput,
      ownEncPubKey,
      selectedGroupMeta.members.map((m) => m.encryptionPubKey),
    );
    if (!res.ok) {
      setAddMemberError(res.error);
      return;
    }
    await addGroupMembers(selectedGroupMeta.groupId, [
      {
        encryptionPubKey: res.encryptionPubKey,
        signingPubKey: res.signingPubKey,
      },
    ]);
    setAddMemberInput("");
  };

  const formatTime = (ts: number) => {
    if (!ts) return "";
    return new Date(ts).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <IconRail className="hidden md:flex" />

      {/* Groups Sidebar */}
      <aside
        className={`${
          selectedGroupChat || showCreateForm ? "hidden md:flex" : "flex"
        } h-full w-full flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-panel)] md:w-[320px] md:shrink-0`}
      >
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-hairline)] px-4">
          <h1 className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
            Groups
          </h1>
          <button
            type="button"
            data-testid="open-create-group"
            onClick={() => {
              setActiveChat(null);
              setShowCreateForm(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-muted)] px-2.5 py-1.5 text-xs font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              className="h-3.5 w-3.5"
              aria-hidden="true"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
            Create Group
          </button>
        </header>

        <div className="flex-1 overflow-y-auto pb-20 md:pb-4">
          {/* Pending Group Invites */}
          {pendingGroupInvites.length > 0 && (
            <div className="border-b border-[var(--border-hairline)] p-3">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Group Invites ({pendingGroupInvites.length})
              </p>
              <div className="space-y-2">
                {pendingGroupInvites.map((invite) => (
                  <div
                    key={invite.groupId}
                    data-testid={`group-invite-${invite.groupId}`}
                    className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-2.5"
                  >
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      {invite.groupName}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                      From{" "}
                      <span className="font-mono">
                        {formatShortKeyHash(invite.senderPubKey)}
                      </span>{" "}
                      ({invite.memberPubKeys.length + 1} members)
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const joined = await acceptGroupInvite(invite.groupId);
                          if (joined) {
                            setShowCreateForm(false);
                            setActiveChat(joined.id);
                          }
                        }}
                        className="rounded-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-white hover:opacity-90"
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => declineGroupInvite(invite.groupId)}
                        className="rounded-md border border-[var(--border-hairline)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-panel)]"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Existing Groups List */}
          {groupChats.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  className="h-5 w-5"
                  aria-hidden="true"
                >
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              </div>
              <p className="text-xs font-medium text-[var(--text-primary)]">
                No encrypted groups yet
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                Create a group by adding member public keys. All messages fan out over pairwise E2EE sessions.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {groupChats.map((chat) => {
                const meta = groups.find((g) => g.groupId === chat.id);
                const memberCount = (meta?.members.length ?? 0) + 1;
                const isSelected = activeChatId === chat.id && !showCreateForm;
                return (
                  <button
                    key={chat.id}
                    type="button"
                    data-testid={`group-row-${chat.id}`}
                    onClick={() => {
                      setShowCreateForm(false);
                      setShowMembersDrawer(false);
                      setActiveChat(chat.id);
                    }}
                    className={`flex w-full items-center justify-between px-4 py-3 text-left transition-colors ${
                      isSelected
                        ? "bg-[var(--bg-elevated)]"
                        : "hover:bg-[var(--bg-elevated)]/60"
                    }`}
                  >
                    <div className="min-w-0 flex-1 pr-3">
                      <div className="truncate text-sm font-medium text-[var(--text-primary)]">
                        {chat.alias}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-secondary)] tabular-nums">
                        {memberCount} members
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                        {formatTime(chat.updatedAt)}
                      </span>
                      {chat.unreadCount > 0 && (
                        <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[var(--accent)] px-1.5 text-[10px] font-semibold text-white tabular-nums">
                          {chat.unreadCount}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* Main Workspace */}
      <main
        className={`${
          selectedGroupChat || showCreateForm ? "flex" : "hidden md:flex"
        } relative min-w-0 flex-1 flex-col bg-[var(--bg-canvas)]`}
      >
        {showCreateForm ? (
          <div className="flex h-full flex-col overflow-y-auto pb-20 md:pb-6">
            <header className="flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="rounded-lg border border-[var(--border-hairline)] px-2 py-1 text-xs text-[var(--text-secondary)] md:hidden"
                >
                  Back
                </button>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Create Encrypted Group
                </h2>
              </div>
            </header>

            <form
              onSubmit={handleCreateGroup}
              className="mx-auto w-full max-w-xl space-y-5 p-6"
            >
              <div>
                <label
                  htmlFor="group-name-input"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Group Name
                </label>
                <input
                  id="group-name-input"
                  data-testid="group-name-input"
                  type="text"
                  required
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="e.g. Operations Team"
                  className="mt-1.5 w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="group-member-key-input"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Add Members by Public Key
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="group-member-key-input"
                    data-testid="group-member-key-input"
                    type="text"
                    value={keyInput}
                    onChange={(e) => {
                      setKeyInput(e.target.value);
                      if (keyError) setKeyError(null);
                    }}
                    placeholder="Paste uqz1.* Share ID or 32-byte public key"
                    className="min-w-0 flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] placeholder:font-sans placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  <button
                    type="button"
                    data-testid="add-group-key-btn"
                    onClick={handleAddDraftKey}
                    className="shrink-0 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-muted)] px-3 py-2 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white"
                  >
                    Add Key
                  </button>
                </div>
                {keyError && (
                  <p
                    data-testid="group-key-error"
                    className="mt-1.5 text-xs text-[var(--danger)]"
                  >
                    {keyError}
                  </p>
                )}

                {directContacts.length > 0 && (
                  <div className="mt-2.5">
                    <select
                      aria-label="Pick from existing contacts"
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) {
                          handlePickContact(e.target.value);
                          e.target.value = "";
                        }
                      }}
                      className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-panel)] px-3 py-2 text-xs text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
                    >
                      <option value="">Or pick from existing contacts...</option>
                      {directContacts.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.alias} ({formatShortKeyHash(c.recipientPubKey)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Pending Member Chips */}
              <div>
                <div className="mb-2 text-xs font-medium text-[var(--text-secondary)]">
                  Pending Members ({draftMembers.length})
                </div>
                {draftMembers.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[var(--border-hairline)] px-3 py-4 text-center text-xs text-[var(--text-muted)]">
                    Add at least 1 other member public key to create this group.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {draftMembers.map((m) => (
                      <span
                        key={m.encryptionPubKey}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--text-primary)]"
                      >
                        <span>{m.alias || m.shortHash}</span>
                        <button
                          type="button"
                          aria-label={`Remove ${m.alias || m.shortHash}`}
                          onClick={() => handleRemoveDraftMember(m.encryptionPubKey)}
                          className="text-[var(--text-muted)] hover:text-[var(--danger)]"
                        >
                          x
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {submitError && (
                <p className="text-xs text-[var(--danger)]">{submitError}</p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="rounded-lg border border-[var(--border-hairline)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="submit-create-group"
                  disabled={isSubmitting || !groupName.trim() || draftMembers.length === 0}
                  className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {isSubmitting ? "Creating..." : "Create Group & Send Invites"}
                </button>
              </div>
            </form>
          </div>
        ) : selectedGroupChat ? (
          <div className="relative flex h-full min-w-0 flex-1 flex-col">
            <div className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] px-4 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[var(--text-primary)]">
                  {selectedGroupChat.alias}
                </span>
                <span className="text-[var(--text-secondary)] tabular-nums">
                  {(selectedGroupMeta?.members.length ?? 0) + 1} members
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowMembersDrawer((v) => !v)}
                className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent-border)]"
              >
                {showMembersDrawer ? "Close Members" : "Members"}
              </button>
            </div>

            {showMembersDrawer && selectedGroupMeta && (
              <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-panel)] p-4">
                <div className="mb-2 text-xs font-semibold text-[var(--text-primary)]">
                  Group Roster (Pairwise E2EE)
                </div>
                <ul className="mb-3 space-y-1.5 text-xs">
                  <li className="flex items-center justify-between rounded-md bg-[var(--bg-elevated)] px-2.5 py-1.5">
                    <span className="font-medium text-[var(--text-primary)]">You</span>
                    <span className="font-mono text-[11px] text-[var(--text-muted)]">
                      {formatShortKeyHash(ownEncPubKey)}
                    </span>
                  </li>
                  {selectedGroupMeta.members.map((m) => (
                    <li
                      key={m.encryptionPubKey}
                      className="flex items-center justify-between rounded-md bg-[var(--bg-elevated)] px-2.5 py-1.5"
                    >
                      <span className="text-[var(--text-primary)]">
                        {m.alias || formatShortKeyHash(m.encryptionPubKey)}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        {formatShortKeyHash(m.encryptionPubKey)}
                      </span>
                    </li>
                  ))}
                </ul>

                <form onSubmit={handleAddMemberToExistingGroup} className="flex gap-2">
                  <input
                    type="text"
                    value={addMemberInput}
                    onChange={(e) => {
                      setAddMemberInput(e.target.value);
                      if (addMemberError) setAddMemberError(null);
                    }}
                    placeholder="Add member public key or uqz1.* Share ID"
                    className="min-w-0 flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:font-sans"
                  />
                  <button
                    type="submit"
                    className="shrink-0 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
                  >
                    Add Member
                  </button>
                </form>
                {addMemberError && (
                  <p className="mt-1 text-xs text-[var(--danger)]">{addMemberError}</p>
                )}
              </div>
            )}

            <div className="min-h-0 flex-1">
              <ChatView />
            </div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              End-to-End Encrypted Groups
            </h2>
            <p className="mt-1.5 max-w-sm text-xs text-[var(--text-secondary)]">
              Select a group from the sidebar or create a new group to send encrypted invites to multiple member keys.
            </p>
            <button
              type="button"
              onClick={() => setShowCreateForm(true)}
              className="mt-4 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
            >
              Create Group
            </button>
          </div>
        )}
      </main>

      <MobileBottomBar />
    </div>
  );
}
