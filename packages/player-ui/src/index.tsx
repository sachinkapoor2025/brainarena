import { uiTokensPackage, uiTokensStatus } from "@brainarena/ui-tokens";

export type { AdminRole } from "@brainarena/shared-types";

export const playerUiFoundation = {
  packageName: "@brainarena/player-ui",
  tokenSource: uiTokensPackage,
  tokenStatus: uiTokensStatus,
} as const;

export { Badge } from "./components/Badge";
export { Button } from "./components/Button";
export { Card } from "./components/Card";
export { ComponentShowcase } from "./components/ComponentShowcase";
export { ConfirmationDialog } from "./components/ConfirmationDialog";
export { DataList } from "./components/DataList";
export type { DataColumn } from "./components/DataList";
export { FeedbackState } from "./components/FeedbackState";
export { PlayerBottomNav, PlayerNavRail, PlayerSidebar } from "./components/PlayerNavigation";
export { Quirk } from "./components/Quirk";
export { StatusIndicator } from "./components/StatusIndicator";
export { TextField } from "./components/TextField";
export { Toggle } from "./components/Toggle";
export { TypeText } from "./components/TypeText";
export { createPlayerAuthClient } from "./auth/player-auth-client";
export type {
  AccountSessionStore,
  GuestSessionStore,
  OpenAttemptStore,
  StoredGuestSession,
} from "./auth/player-auth-client";
export {
  createBrowserPushPermissionSource,
  createExpoPushPermissionSource,
  createUnsupportedPushPermissionSource,
} from "./notifications/push-permission-source";
export { settlePushRegistration } from "./notifications/push-registration";
export type { PushRegistrationSource } from "./notifications/push-registration";
export type { PlayerAuthClient, PlayerAuthResult } from "./auth/player-auth-client";
export { PlayerShell } from "./navigation/PlayerShell";
export {
  activeDestination,
  resolvePlayerRoute,
  shellChrome,
  shellDestinations,
} from "./navigation/routes";
export type { PlayerPlatform, ResolvedPlayerRoute, ShellChrome } from "./navigation/routes";
export { playerFontSources } from "./fonts";
export {
  badgeChrome,
  buttonChrome,
  canActivate,
  cardChrome,
  dialogChrome,
  feedbackChrome,
  fieldChrome,
  playerDestinations,
  quirkUnavailablePoses,
  statusChrome,
  toggleChrome,
  unavailableGlyphFont,
  validationMessage,
} from "./styles";
export type { BadgeVariant, ButtonVariant, PlayerDestinationId, QuirkPose } from "./styles";
