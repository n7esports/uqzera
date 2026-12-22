import { ChatBubbleIcon } from "../components/icons/outline/ChatBubbleIcon";
import { ShieldIcon } from "../components/icons/outline/ShieldIcon";
import { WifiOffIcon } from "../components/icons/outline/WifiOffIcon";
import { SendIcon } from "../components/icons/outline/SendIcon";
import { QrShareIcon } from "../components/icons/outline/QrShareIcon";
import { DocumentIcon } from "../components/icons/outline/DocumentIcon";
import { DisappearingTimerIcon } from "../components/icons/outline/DisappearingTimerIcon";
import { ChannelsIcon } from "../components/icons/outline/ChannelsIcon";
import { EncryptedBackupIcon } from "../components/icons/outline/EncryptedBackupIcon";
import { TorModeIcon } from "../components/icons/outline/TorModeIcon";
import { AttachmentIcon } from "../components/icons/outline/AttachmentIcon";
import type { ComponentType } from "react";

/**
 * A guide action either navigates to a real route (`href`) or asks the guide
 * page to run an in-app intent (`intent`). `comingSoon` marks features that
 * are not wired up yet so the UI can disable the button instead of sending
 * the user to a 404.
 */
export type GuideAction = {
  label: string;
  href?: string;
  intent?: "new-chat" | "key-exchange";
  comingSoon?: boolean;
};

export type GuideSection = {
  heading: string;
  caption: string;
  items: {
    icon: ComponentType<{ className?: string }>;
    title: string;
    body: string;
    action?: GuideAction;
  }[];
};

export const guideIntro =
  "Hi, I'm your UQZERA guide. Everything below is grouped so you can find a feature fast.";

export const guideSections: GuideSection[] = [
  {
    heading: "Getting started",
    caption: "The three things you'll do most",
    items: [
      {
        icon: ChatBubbleIcon,
        title: "Start a private chat",
        body: "Open a new conversation and add someone by their public key or QR code. Messages are encrypted on this device before they ever leave it.",
        action: { label: "Start a chat", intent: "new-chat" },
      },
      {
        icon: QrShareIcon,
        title: "Exchange keys & add contacts",
        body: "Show your own QR / public key, or scan a contact's code to add them. UQZERA has no username directory: the key is the identity.",
        action: { label: "Open key exchange", intent: "key-exchange" },
      },
      {
        icon: DocumentIcon,
        title: "Private Notes",
        body: "A personal, encrypted space for drafts and links. Stored only on this device and never sent through the relay.",
        action: { label: "Open Notes", href: "/notes" },
      },
    ],
  },
  {
    heading: "Privacy controls",
    caption: "Lock down on your terms",
    items: [
      {
        icon: DisappearingTimerIcon,
        title: "Self-destructing messages",
        body: "Attach a timer from the composer TTL selector (5m, 1h, 24h, or Off) or type /ttl 1h. Messages expire cleanly on schedule.",
        action: { label: "Open Chats", href: "/chats" },
      },
      {
        icon: EncryptedBackupIcon,
        title: "Encrypted backup",
        body: "Export a passphrase-encrypted .uqz.enc archive of your local chats and notes anytime from Settings -> Storage & Backup.",
        action: { label: "Open Storage & Backup", href: "/settings?section=storage" },
      },
      {
        icon: ShieldIcon,
        title: "Verify before you trust",
        body: "Compare public keys out-of-band before your first message to be sure no one is impersonating your contact.",
      },
    ],
  },
  {
    heading: "Using the app",
    caption: "Day-to-day actions",
    items: [
      {
        icon: AttachmentIcon,
        title: "Reactions, Markdown & slash commands",
        body: "Use *bold*, _italic_, ~strike~, `code`, or slash commands (/ttl, /poll, /verify, /export). Long-press a message (or tap the top-right chevron) to reply, react, star, pin, or delete.",
      },
      {
        icon: WifiOffIcon,
        title: "Works offline",
        body: "No relay? No problem. Messages queue locally and send the moment you're back online. Nothing is lost.",
      },
    ],
  },
  {
    heading: "On the roadmap",
    caption: "Planned future capabilities",
    items: [
      {
        icon: ChannelsIcon,
        title: "Channels",
        body: "Broadcast to many people at once, public or invite-only, still end-to-end encrypted.",
        action: { label: "Coming soon", href: "/chats/channels", comingSoon: true },
      },
      {
        icon: TorModeIcon,
        title: "Tor mode",
        body: "Route traffic through Tor to hide your IP address. Off by default.",
        action: { label: "Coming soon", comingSoon: true },
      },
    ],
  },
];

export const guideOutro = {
  icon: SendIcon,
  title: "You're all set",
  body: "That's the tour. I'll be pinned in your sidebar whenever you need a refresher.",
  action: { label: "Send a message", intent: "new-chat" } as GuideAction,
};
