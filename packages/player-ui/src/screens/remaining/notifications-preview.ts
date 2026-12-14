export const notificationsPreviewKind = "development-preview" as const;

export type InboxView = "inbox" | "detail" | "empty" | "loading" | "error" | "quiet";

export type QuietChoice = "off" | "kolkata-night";

export interface PreviewNotification {
  id: string;
  lane: string;
  title: string;
  body: string;
  unread: boolean;
}

export const quietChoices = [
  { id: "off", label: "Off" },
  { id: "kolkata-night", label: "10:00 PM – 08:00 AM · Asia/Kolkata (UTC+05:30)" },
] as const satisfies readonly { id: QuietChoice; label: string }[];

export const initialNotifications: readonly PreviewNotification[] = [
  {
    id: "daily",
    lane: "Engagement · unread",
    title: "New Daily Case Ready!",
    body: "The Missing Mango Cake is live in Mystery Zone (up to 100 pts). Resets daily at 00:00 UTC.",
    unread: true,
  },
  {
    id: "device",
    lane: "Essential security · unread",
    title: "New-Device Sign In",
    body: "Sample copy: Desktop Web session started from Bengaluru, IN. Not a real sign-in.",
    unread: true,
  },
  {
    id: "spark",
    lane: "Read · achievement",
    title: "7-Day Spark Earned",
    body: "Sample achievement line from the artboard. No trophy was awarded.",
    unread: false,
  },
];

export function markNotificationRead(
  items: readonly PreviewNotification[],
  id: string,
): readonly PreviewNotification[] {
  return items.map((item) => (item.id === id ? { ...item, unread: false } : item));
}

export function markAllNotificationsRead(
  items: readonly PreviewNotification[],
): readonly PreviewNotification[] {
  return items.map((item) => ({ ...item, unread: false }));
}

export function unreadCount(items: readonly PreviewNotification[]): number {
  return items.filter((item) => item.unread).length;
}

export function selectQuietHours(choice: QuietChoice) {
  const selected = quietChoices.find((item) => item.id === choice);
  return {
    kind: notificationsPreviewKind,
    choice,
    label: selected?.label ?? "Off",
    deliversNotifications: false as const,
    persisted: false as const,
  };
}

export function promotionalOptIn(enabled: boolean) {
  return {
    kind: notificationsPreviewKind,
    enabled,
    mailSent: false as const,
    persisted: false as const,
  };
}
