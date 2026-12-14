export const securityPreviewKind = "development-preview" as const;

export type SecurityArrangement = "phone" | "tablet" | "desktop";

export interface PreviewDevice {
  id: string;
  name: string;
  detail: string;
  current: boolean;
}

const phoneDevices: readonly PreviewDevice[] = [
  {
    id: "iphone",
    name: "iPhone 15 · Expo App",
    detail: "Last active: Just now · development preview device",
    current: true,
  },
  {
    id: "desktop-web",
    name: "Desktop Web · Chrome",
    detail: "Last active: 14 mins ago · Bengaluru, IN · development preview device",
    current: false,
  },
];

const tabletDevices: readonly PreviewDevice[] = [
  {
    id: "ipad",
    name: "iPad Air · Safari Web",
    detail: "Last active: Just now · Bengaluru, IN · development preview device",
    current: true,
  },
  {
    id: "desktop-web",
    name: "Desktop Web · Chrome",
    detail: "Last active: 14 mins ago · development preview device",
    current: false,
  },
];

const desktopDevices: readonly PreviewDevice[] = [
  {
    id: "desktop-web",
    name: "Desktop Web · Chrome on macOS",
    detail: "Last active: Just now · Bengaluru, IN · development preview device",
    current: true,
  },
  {
    id: "iphone",
    name: "iPhone 15 · Expo App",
    detail: "Last active: 2 hours ago · development preview device",
    current: false,
  },
];

export function previewDevices(arrangement: SecurityArrangement): readonly PreviewDevice[] {
  if (arrangement === "phone") {
    return phoneDevices;
  }
  if (arrangement === "tablet") {
    return tabletDevices;
  }
  return desktopDevices;
}

export function previewRevoke(action: "one" | "others") {
  return {
    kind: securityPreviewKind,
    action,
    revokedOnServer: false as const,
    sessionsEnded: 0,
    message:
      action === "one"
        ? "Preview only. No device was signed out. The current preview session stays listed."
        : "Preview only. Other sessions were not logged out.",
  };
}

export function previewPasswordChange(next: string, confirm: string) {
  if (next.length === 0 || confirm.length === 0) {
    return {
      changed: false as const,
      ok: false as const,
      message: "Enter and confirm a new password.",
    };
  }
  if (next !== confirm) {
    return {
      changed: false as const,
      ok: false as const,
      message: "The two passwords do not match.",
    };
  }
  return {
    changed: false as const,
    ok: true as const,
    message: "Preview only. The password was not changed and no security email was sent.",
  };
}
