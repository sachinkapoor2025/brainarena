import { colors, spacing } from "@brainarena/ui-tokens";
import type { NavigationPattern } from "@brainarena/ui-tokens";
import { useState } from "react";
import { View } from "react-native";
import { Toggle } from "../../components/Toggle";
import { TypeText } from "../../components/TypeText";
import { homeArrangement } from "../screen-layout";
import { PreviewNotice } from "../PreviewNotice";
import {
  aiHintRule,
  initialAiPreview,
  initialPrivacyPreview,
  privacyCountryLock,
  settingsSaveResult,
  toggleAi,
  togglePrivacy,
} from "./settings-preview";

export function PrivacyScreen({
  pattern,
  focus,
}: {
  pattern: NavigationPattern;
  focus: "privacy" | "ai";
}) {
  const arrangement = homeArrangement(pattern);
  const combined = arrangement !== "phone";
  const [privacy, setPrivacy] = useState(initialPrivacyPreview);
  const [ai, setAi] = useState(initialAiPreview);
  const saved = settingsSaveResult();
  const privacyBlock = (
    <View style={{ gap: spacing.sm }}>
      <TypeText role="titleLg">Profile privacy</TypeText>
      <Toggle
        variant="description"
        label="World Leaderboard Visibility"
        description="Show your handle and points on global rankings."
        accessibilityLabel="World leaderboard visibility"
        value={privacy.worldVisibility}
        onValueChange={() => {
          setPrivacy(togglePrivacy(privacy, "worldVisibility"));
        }}
      />
      <Toggle
        variant="description"
        label="Show Registered Country"
        description="Display the India badge beside the sample global rank."
        accessibilityLabel="Show registered country"
        value={privacy.countryBadge}
        onValueChange={() => {
          setPrivacy(togglePrivacy(privacy, "countryBadge"));
        }}
      />
      <Toggle
        variant="description"
        label="Spoiler-Free Share Cards"
        description="Hide suspect names and solutions when sharing scores."
        accessibilityLabel="Spoiler-free share cards"
        value={privacy.spoilerFreeShares}
        onValueChange={() => {
          setPrivacy(togglePrivacy(privacy, "spoilerFreeShares"));
        }}
      />
      <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
        {privacyCountryLock}
      </TypeText>
    </View>
  );
  const aiBlock = (
    <View style={{ gap: spacing.sm }}>
      <TypeText role="titleLg">AI helper (Quirk)</TypeText>
      <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
        {aiHintRule}
      </TypeText>
      <Toggle
        variant="description"
        label="Enable Quirk Nudges"
        description="Offer a gentle prompt after the first free miss. No prompt is generated here."
        accessibilityLabel="Enable Quirk nudges"
        value={ai.nudges}
        onValueChange={() => {
          setAi(toggleAi(ai, "nudges"));
        }}
      />
      <Toggle
        variant="description"
        label="Post-Case Explanation"
        description="The design summarizes a clue after a solve or reveal. This preview writes no explanation."
        accessibilityLabel="Post-case explanation"
        value={ai.postCaseExplanation}
        onValueChange={() => {
          setAi(toggleAi(ai, "postCaseExplanation"));
        }}
      />
      <Toggle
        variant="description"
        label="Strict Solo Mode"
        description="Hide all AI nudges during ranked play."
        accessibilityLabel="Strict solo mode"
        value={ai.strictSolo}
        onValueChange={() => {
          setAi(toggleAi(ai, "strictSolo"));
        }}
      />
    </View>
  );
  return (
    <View style={{ gap: spacing.xl, maxWidth: arrangement === "desktop" ? 840 : "100%" }}>
      <PreviewNotice message="Local preview switches. Server-side privacy and AI settings were not changed." />
      <TypeText role="headlineLg" responsive>
        {combined
          ? "Privacy & AI Helper Settings"
          : focus === "ai"
            ? "AI Helper Settings"
            : "Privacy Settings"}
      </TypeText>
      {combined ? (
        focus === "ai" ? (
          <>
            {aiBlock}
            {privacyBlock}
          </>
        ) : (
          <>
            {privacyBlock}
            {aiBlock}
          </>
        )
      ) : focus === "ai" ? (
        aiBlock
      ) : (
        privacyBlock
      )}
      <TypeText role="bodySm" color={colors.onSurfaceVariant}>
        Saved on the server: {saved.persisted ? "yes" : "no"}.
      </TypeText>
    </View>
  );
}
