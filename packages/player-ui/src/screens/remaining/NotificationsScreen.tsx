import { colors, spacing } from "@brainarena/ui-tokens";
import { useState } from "react";
import { View } from "react-native";
import { Button } from "../../components/Button";
import { FeedbackState } from "../../components/FeedbackState";
import { Toggle } from "../../components/Toggle";
import { TypeText } from "../../components/TypeText";
import { PreviewNotice } from "../PreviewNotice";
import { SegmentTabs } from "../SegmentTabs";
import {
  initialNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  promotionalOptIn,
  quietChoices,
  selectQuietHours,
  unreadCount,
} from "./notifications-preview";
import type { InboxView, PreviewNotification, QuietChoice } from "./notifications-preview";

export function NotificationsScreen() {
  const [items, setItems] = useState<readonly PreviewNotification[]>(initialNotifications);
  const [view, setView] = useState<InboxView>("inbox");
  const [quiet, setQuiet] = useState<QuietChoice>("kolkata-night");
  const [promo, setPromo] = useState(false);
  const quietResult = selectQuietHours(quiet);
  const promoResult = promotionalOptIn(promo);
  const selected = items.find((item) => item.id === "daily");
  return (
    <View style={{ gap: spacing.xl, maxWidth: "100%" }}>
      <PreviewNotice message="Sample inbox. Nothing is delivered, and quiet hours are not scheduled." />
      <View style={{ gap: spacing.sm }}>
        <TypeText role="headlineLg" responsive>
          Notifications
        </TypeText>
        <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
          Unread in this preview: {String(unreadCount(items))}.
        </TypeText>
      </View>
      <SegmentTabs
        label="Notification sections"
        tabs={[
          { id: "inbox", label: "Inbox" },
          { id: "detail", label: "Detail" },
          { id: "empty", label: "Empty" },
          { id: "loading", label: "Loading" },
          { id: "error", label: "Error" },
          { id: "quiet", label: "Quiet Hours" },
        ]}
        selected={view === "inbox" ? "inbox" : view}
        onSelect={(next) => {
          setView(next);
        }}
      />
      {view === "inbox" ? (
        <View style={{ gap: spacing.sm }}>
          <Button
            variant="tertiary"
            onPress={() => {
              setItems(markAllNotificationsRead(items));
            }}
          >
            Mark all read
          </Button>
          {items.map((item) => (
            <View key={item.id} style={{ gap: spacing.xs, maxWidth: "100%" }}>
              <TypeText role="labelSm" uppercase color={colors.primary}>
                {item.unread ? item.lane : item.lane.replace("unread", "read")}
              </TypeText>
              <TypeText role="titleLg">{item.title}</TypeText>
              <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
                {item.body}
              </TypeText>
              {item.unread ? (
                <Button
                  variant="secondary"
                  onPress={() => {
                    setItems(markNotificationRead(items, item.id));
                  }}
                >
                  Mark as read
                </Button>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
      {view === "detail" && selected !== undefined ? (
        <View style={{ gap: spacing.sm }}>
          <TypeText role="labelSm" uppercase color={colors.primary}>
            Notification detail
          </TypeText>
          <TypeText role="titleLg">{selected.title}</TypeText>
          <TypeText role="bodyMd">{selected.body}</TypeText>
          <TypeText role="bodySm" color={colors.onSurfaceVariant}>
            Previous dailies stay playable in practice mode without ranking points. This detail was
            not pushed to a device.
          </TypeText>
        </View>
      ) : null}
      {view === "empty" ? (
        <FeedbackState
          kind="empty"
          eyebrow="Empty state"
          title="You're all caught up!"
          message="No new notifications. This is a local preview of the empty inbox."
        />
      ) : null}
      {view === "loading" ? (
        <FeedbackState
          kind="loading"
          eyebrow="Loading state"
          title="Syncing notifications..."
          message="Nothing is being fetched."
        />
      ) : null}
      {view === "error" ? (
        <FeedbackState
          kind="error"
          eyebrow="Error state"
          title="Could not load inbox."
          message="Preview of the error state. Retry does not call a server."
          onRetry={() => {
            setView("inbox");
          }}
        />
      ) : null}
      {view === "quiet" ? (
        <View style={{ gap: spacing.md }}>
          <TypeText role="titleLg">Quiet hours</TypeText>
          <SegmentTabs
            label="Quiet hours"
            tabs={quietChoices}
            selected={quiet}
            onSelect={setQuiet}
          />
          <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
            {quietResult.label}. Delivery scheduled: no.
          </TypeText>
          <Toggle
            variant="description"
            label="Promotional emails (opt-in)"
            description="Separate from essential security and account alerts. No mail is sent."
            accessibilityLabel="Promotional emails"
            value={promo}
            onValueChange={(value) => {
              setPromo(value);
            }}
          />
          <TypeText role="bodySm" color={colors.onSurfaceVariant}>
            Promotional mail sent: {promoResult.mailSent ? "yes" : "no"}. Security mail in the
            design ignores quiet hours.
          </TypeText>
        </View>
      ) : null}
    </View>
  );
}
