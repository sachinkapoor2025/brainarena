import type { NavigationPattern } from "@brainarena/ui-tokens";
import type { PlayerAuthClient } from "../auth/player-auth-client";
import type { PushRegistrationSource } from "../notifications/push-registration";
import type { PlayerPlatform, ResolvedPlayerRoute } from "../navigation/routes";
import { RoutePlaceholder } from "../navigation/RoutePlaceholder";
import type { QuirkPose } from "../styles";
import { GuestEntryScreen } from "./GuestEntryScreen";
import { ProductState } from "./ProductState";
import { HomeDashboard } from "./HomeDashboard";
import { LoggedOutHome } from "./LoggedOutHome";
import { TransferScreen } from "./TransferScreen";
import { WelcomeScreen } from "./WelcomeScreen";
import { ChallengeExperience } from "./challenge/ChallengeExperience";
import { LiveChallenge } from "./challenge/LiveChallenge";
import { AchievementsScreen } from "./remaining/AchievementsScreen";
import { DeletionScreen } from "./remaining/DeletionScreen";
import { LeaderboardScreen } from "./remaining/LeaderboardScreen";
import { NotificationsScreen } from "./remaining/NotificationsScreen";
import { ProfileScreen } from "./remaining/ProfileScreen";
import { ReportsScreen } from "./remaining/ReportsScreen";
import { SecurityScreen } from "./remaining/SecurityScreen";
import { PrivacyScreen } from "./remaining/SettingsScreens";
import { ZoneDetailScreen } from "./remaining/ZoneDetailScreen";
import { ZoneDiscovery } from "./ZoneDiscovery";
import type { ZoneSlug } from "./zone-catalogue";
import { zoneCatalogue } from "./zone-catalogue";

export function PlayerScreens({
  route,
  platform,
  pattern,
  quirkPose,
  quirkPlacement,
  onNavigate,
  auth,
  pushRegistration,
}: {
  route: ResolvedPlayerRoute;
  platform: PlayerPlatform;
  pattern: NavigationPattern;
  quirkPose: QuirkPose | null;
  quirkPlacement: "inline" | "stage" | "panel";
  onNavigate: (path: string) => void;
  auth?: PlayerAuthClient;
  pushRegistration?: PushRegistrationSource;
}) {
  if (route.id === "welcome") {
    return <WelcomeScreen pattern={pattern} onNavigate={onNavigate} />;
  }
  if (route.id === "web-home") {
    return (
      <LoggedOutHome
        pattern={pattern}
        section={route.section}
        onNavigate={onNavigate}
        auth={auth}
      />
    );
  }
  if (route.id === "enter") {
    return (
      <GuestEntryScreen
        pattern={pattern}
        panel={route.panel}
        onNavigate={onNavigate}
        auth={auth}
        pushRegistration={pushRegistration}
      />
    );
  }
  if (route.id === "transfer") {
    return <TransferScreen pattern={pattern} onNavigate={onNavigate} auth={auth} />;
  }
  if (route.id === "home") {
    return (
      <HomeDashboard
        pattern={pattern}
        preview={route.preview}
        onNavigate={onNavigate}
        auth={auth}
      />
    );
  }
  if (route.id === "zones") {
    return <ZoneDiscovery pattern={pattern} onNavigate={onNavigate} auth={auth} />;
  }
  const zoneSlug = route.params.zone ?? "";
  if (route.id === "zone" && isZoneSlug(zoneSlug)) {
    return <ZoneDetailScreen slug={zoneSlug} onNavigate={onNavigate} auth={auth} />;
  }
  if (route.id === "challenge") {
    const challengeId = route.params.id ?? "";
    if (auth !== undefined && challengeId.length > 0) {
      return <LiveChallenge challengeId={challengeId} auth={auth} onNavigate={onNavigate} />;
    }
    return <ChallengeExperience pattern={pattern} onNavigate={onNavigate} />;
  }
  if (route.id === "leaderboards" || route.id === "country-leaderboard") {
    return (
      <LeaderboardScreen
        pattern={pattern}
        scope={route.id === "country-leaderboard" ? "country" : "world"}
        onNavigate={onNavigate}
      />
    );
  }
  if (route.id === "achievements") {
    return <AchievementsScreen pattern={pattern} onNavigate={onNavigate} auth={auth} />;
  }
  if (route.id === "profile") {
    return <ProfileScreen pattern={pattern} onNavigate={onNavigate} auth={auth} />;
  }
  if (route.id === "privacy" || route.id === "ai") {
    if (auth !== undefined) {
      return (
        <ProductState
          title={route.id === "ai" ? "AI helper" : "Privacy"}
          message={
            route.id === "ai"
              ? "Hints stay inside each game."
              : "Privacy choices stay with your account."
          }
        />
      );
    }
    return <PrivacyScreen pattern={pattern} focus={route.id === "ai" ? "ai" : "privacy"} />;
  }
  if (route.id === "notifications") {
    if (auth !== undefined) {
      return <ProductState title="Notifications" message="You have no notifications." />;
    }
    return <NotificationsScreen />;
  }
  if (route.id === "security") {
    if (auth !== undefined) {
      return (
        <ProductState
          title="Security"
          message="This browser is using your current guest or account session."
        />
      );
    }
    return <SecurityScreen pattern={pattern} />;
  }
  if (route.id === "reports") {
    if (auth !== undefined) {
      return <ProductState title="Reports" message="You have no reports." />;
    }
    return <ReportsScreen />;
  }
  if (route.id === "deletion") {
    if (auth !== undefined) {
      return (
        <ProductState
          title="Account deletion"
          message="Account deletion is not available from this screen."
        />
      );
    }
    return <DeletionScreen />;
  }
  return (
    <RoutePlaceholder
      route={route}
      platform={platform}
      quirkPose={quirkPose}
      quirkPlacement={quirkPlacement}
      onNavigate={onNavigate}
    />
  );
}

function isZoneSlug(value: string): value is ZoneSlug {
  return zoneCatalogue.some((zone) => zone.slug === value);
}
