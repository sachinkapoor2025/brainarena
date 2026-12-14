export const settingsPreviewKind = "development-preview" as const;

export interface PrivacyPreview {
  worldVisibility: boolean;
  countryBadge: boolean;
  spoilerFreeShares: boolean;
}

export interface AiPreview {
  nudges: boolean;
  postCaseExplanation: boolean;
  strictSolo: boolean;
}

export type PrivacyKey = keyof PrivacyPreview;
export type AiKey = keyof AiPreview;

export const initialPrivacyPreview: PrivacyPreview = {
  worldVisibility: true,
  countryBadge: true,
  spoilerFreeShares: true,
};

export const initialAiPreview: AiPreview = {
  nudges: true,
  postCaseExplanation: false,
  strictSolo: false,
};

export const privacyCountryLock =
  "Your registered country is India. Viewing other country leaderboards never alters your home rank.";

export const aiHintRule =
  "Quirk only asks guiding questions in the design. Paid hints still cost 15 bonus points. This preview sends nothing to an assistant.";

export function togglePrivacy(current: PrivacyPreview, key: PrivacyKey): PrivacyPreview {
  return { ...current, [key]: !current[key] };
}

export function toggleAi(current: AiPreview, key: AiKey): AiPreview {
  return { ...current, [key]: !current[key] };
}

export function settingsSaveResult() {
  return {
    kind: settingsPreviewKind,
    persisted: false as const,
    serverChanged: false as const,
  };
}

export function nudgesVisible(settings: AiPreview): boolean {
  return settings.nudges && !settings.strictSolo;
}
