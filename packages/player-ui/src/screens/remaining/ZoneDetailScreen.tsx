import { colors, radius, spacing } from "@brainarena/ui-tokens";
import { useEffect, useState } from "react";
import { View } from "react-native";
import type { CatalogueChallenge, PlayerAuthClient } from "../../auth/player-auth-client";
import { Button } from "../../components/Button";
import { FeedbackState } from "../../components/FeedbackState";
import { TypeText } from "../../components/TypeText";
import { ZoneMark } from "../ZoneMark";
import type { ZoneSlug } from "../zone-catalogue";
import { zoneDetail } from "./zone-detail";
import type { ZoneDetail } from "./zone-detail";

export function ZoneDetailScreen({
  slug,
  onNavigate,
  auth,
}: {
  slug: ZoneSlug;
  onNavigate: (path: string) => void;
  auth?: PlayerAuthClient;
}) {
  if (auth === undefined) {
    return <EmptyZone slug={slug} detail={zoneDetail(slug)} />;
  }
  return <LiveZone slug={slug} onNavigate={onNavigate} auth={auth} />;
}

function LiveZone({
  slug,
  onNavigate,
  auth,
}: {
  slug: ZoneSlug;
  onNavigate: (path: string) => void;
  auth: PlayerAuthClient;
}) {
  const detail = zoneDetail(slug);
  const [items, setItems] = useState<readonly CatalogueChallenge[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void auth.listPublishedChallenges(slug).then((result) => {
      if (cancelled) {
        return;
      }
      if (!result.ok) {
        setError(result.message);
        setItems([]);
        return;
      }
      setItems(result.data);
    });
    return () => {
      cancelled = true;
    };
  }, [auth, slug]);
  if (items === null && error === null) {
    return (
      <FeedbackState
        kind="loading"
        eyebrow={detail.eyebrow}
        title="Loading challenges"
        message="Published challenges are loading from the server."
      />
    );
  }
  if (error !== null) {
    return (
      <FeedbackState
        kind="error"
        eyebrow={detail.eyebrow}
        title="Catalogue unavailable"
        message={error}
      />
    );
  }
  if (items === null || items.length === 0) {
    return <EmptyZone slug={slug} detail={detail} />;
  }
  return (
    <View style={{ gap: spacing.xl, maxWidth: "100%" }}>
      <View
        style={{ flexDirection: "row", gap: spacing.lg, alignItems: "center", maxWidth: "100%" }}
      >
        <ZoneMark slug={slug} size={72} />
        <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: spacing.xs }}>
          <TypeText role="labelSm" uppercase color={colors.primary}>
            {detail.eyebrow}
          </TypeText>
          <TypeText role="headlineLg" responsive>
            Published challenges
          </TypeText>
        </View>
      </View>
      <View style={{ gap: spacing.sm, maxWidth: "100%" }}>
        {items.map((item) => (
          <Button
            key={item.id}
            variant="secondary"
            fill
            onPress={() => {
              onNavigate(`/challenges/${item.id}`);
            }}
          >
            {item.title}
          </Button>
        ))}
      </View>
    </View>
  );
}

function EmptyZone({ slug, detail }: { slug: ZoneSlug; detail: ZoneDetail }) {
  return (
    <View style={{ gap: spacing.xl, maxWidth: "100%" }}>
      <View
        style={{ flexDirection: "row", gap: spacing.lg, alignItems: "center", maxWidth: "100%" }}
      >
        <ZoneMark slug={slug} size={72} />
        <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: spacing.xs }}>
          <TypeText role="labelSm" uppercase color={colors.primary}>
            {detail.eyebrow}
          </TypeText>
          <TypeText role="headlineLg" responsive>
            No published challenges
          </TypeText>
        </View>
      </View>
      <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
        {detail.summary}
      </TypeText>
      <View
        style={{
          gap: spacing.sm,
          maxWidth: "100%",
          borderRadius: radius.xl,
          backgroundColor: colors.surfaceContainerLow,
          padding: spacing.lg,
        }}
      >
        <TypeText role="labelSm" uppercase color={colors.primary}>
          Empty
        </TypeText>
        <TypeText role="bodyMd">
          Drafts, rejected versions, and unpublished changes are not listed. A published challenge
          does not become the daily case.
        </TypeText>
      </View>
    </View>
  );
}
