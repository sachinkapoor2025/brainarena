import { colors, radius, spacing, stroke } from "@brainarena/ui-tokens";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import { TypeText } from "./TypeText";

export interface DataColumn<Row> {
  id: string;
  header: string;
  flex: number;
  align?: "start" | "end";
  font?: "body" | "mono";
  render: (row: Row) => string;
  tone?: (row: Row) => "default" | "danger" | "brand";
}

export interface DataListProps<Row> {
  columns: readonly DataColumn<Row>[];
  rows: readonly Row[];
  layout: "table" | "cards";
  getRowId: (row: Row) => string;
  title: (row: Row) => string;
  supporting?: (row: Row) => string;
  selectedId?: string;
  onPressRow?: (row: Row) => void;
  accessibilityLabel: string;
}

export function DataList<Row>({
  columns,
  rows,
  layout,
  getRowId,
  title,
  supporting,
  selectedId,
  onPressRow,
  accessibilityLabel,
}: DataListProps<Row>) {
  if (layout === "cards") {
    return (
      <View
        role="list"
        accessibilityLabel={accessibilityLabel}
        style={{ gap: spacing.md, maxWidth: 390, width: "100%" }}
      >
        {rows.map((row) => {
          const id = getRowId(row);
          const selected = id === selectedId;
          return (
            <CardRow
              key={id}
              selected={selected}
              onPress={onPressRow === undefined ? undefined : () => onPressRow(row)}
            >
              <View
                style={{ flexDirection: "row", justifyContent: "space-between", gap: spacing.sm }}
              >
                <TypeText role="monoSm" color={colors.primary}>
                  {columns[0]?.render(row) ?? ""}
                </TypeText>
                <TypeText role="monoSm" color={toneColor(columns[columns.length - 1]?.tone?.(row))}>
                  {columns[columns.length - 1]?.render(row) ?? ""}
                </TypeText>
              </View>
              <TypeText role="titleMd">{title(row)}</TypeText>
              {supporting === undefined ? null : (
                <TypeText role="bodySm" color={colors.onSurfaceVariant}>
                  {supporting(row)}
                </TypeText>
              )}
            </CardRow>
          );
        })}
      </View>
    );
  }
  return (
    <View
      role="table"
      accessibilityLabel={accessibilityLabel}
      style={{
        alignSelf: "stretch",
        maxWidth: "100%",
        borderRadius: radius.lg,
        backgroundColor: colors.surfaceContainerLowest,
        borderWidth: stroke.hairline,
        borderColor: colors.outline,
        overflow: "hidden",
      }}
    >
      <View
        role="row"
        style={{
          flexDirection: "row",
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.sm,
          backgroundColor: colors.surfaceContainerLow,
          gap: spacing.sm,
        }}
      >
        {columns.map((column) => (
          <View
            key={column.id}
            style={{
              flex: column.flex,
              alignItems: column.align === "end" ? "flex-end" : "flex-start",
            }}
          >
            <TypeText role="labelSm" uppercase color={colors.onSurfaceVariant}>
              {column.header}
            </TypeText>
          </View>
        ))}
      </View>
      {rows.map((row) => {
        const id = getRowId(row);
        const selected = id === selectedId;
        return (
          <CardRow
            key={id}
            selected={selected}
            onPress={onPressRow === undefined ? undefined : () => onPressRow(row)}
            table
          >
            {columns.map((column) => (
              <View
                key={column.id}
                style={{
                  flex: column.flex,
                  alignItems: column.align === "end" ? "flex-end" : "flex-start",
                }}
              >
                <TypeText
                  role={column.font === "mono" ? "monoSm" : "bodySm"}
                  color={toneColor(column.tone?.(row))}
                >
                  {column.render(row)}
                </TypeText>
              </View>
            ))}
          </CardRow>
        );
      })}
    </View>
  );
}

function toneColor(tone: "default" | "danger" | "brand" | undefined): string {
  if (tone === "danger") {
    return colors.error;
  }
  if (tone === "brand") {
    return colors.primary;
  }
  return colors.onSurface;
}

function CardRow({
  children,
  selected,
  onPress,
  table = false,
}: {
  children: ReactNode;
  selected: boolean;
  onPress?: () => void;
  table?: boolean;
}) {
  const frame = {
    backgroundColor: selected ? colors.primaryContainer : colors.surfaceContainerLowest,
    borderWidth: table ? 0 : stroke.hairline,
    borderTopWidth: table ? stroke.hairline : stroke.hairline,
    borderColor: colors.outline,
    borderRadius: table ? 0 : radius.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.xs,
    flexDirection: table ? ("row" as const) : ("column" as const),
    alignItems: table ? ("center" as const) : ("stretch" as const),
  };
  if (onPress === undefined) {
    return <View style={frame}>{children}</View>;
  }
  return (
    <Pressable
      role="button"
      accessibilityState={{ selected }}
      tabIndex={0}
      onPress={onPress}
      style={({ pressed }) => ({ ...frame, opacity: pressed ? 0.85 : 1 })}
    >
      {children}
    </Pressable>
  );
}
