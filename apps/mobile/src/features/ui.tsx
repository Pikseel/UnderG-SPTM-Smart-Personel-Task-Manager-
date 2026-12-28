import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

// Small shared pieces for the planning screens, styled like SettingsScreen.
export function Button({
  title,
  onPress,
  disabled = false,
  kind = "plain",
  label,
}: {
  title: string;
  onPress: () => unknown;
  disabled?: boolean;
  kind?: "plain" | "primary" | "danger" | "selected";
  label?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      accessibilityState={{ disabled, selected: kind === "selected" }}
      disabled={disabled}
      onPress={() => void onPress()}
      style={[ui.button, ui[kind], disabled && ui.disabled]}
    >
      <Text
        style={[
          ui.buttonText,
          (kind === "primary" || kind === "danger") && ui.light,
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}
export function Card({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  return (
    <View style={ui.card}>
      {title ? (
        <Text accessibilityRole="header" style={ui.title}>
          {title}
        </Text>
      ) : null}
      {children}
    </View>
  );
}
export function Feedback({
  busy,
  error,
  status,
}: {
  busy: boolean;
  error: string;
  status: string;
}) {
  return (
    <>
      {busy ? <Text style={ui.muted}>İşleniyor…</Text> : null}
      {status ? (
        <Text accessibilityLiveRegion="polite" style={ui.status}>
          {status}
        </Text>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={ui.error}>
          {error}
        </Text>
      ) : null}
    </>
  );
}
export const ui = StyleSheet.create({
  screen: { gap: 16 },
  card: { gap: 12, padding: 18, backgroundColor: "white", borderRadius: 18 },
  title: { fontSize: 21, fontWeight: "700", color: "#1c362e" },
  subtitle: { fontSize: 15, fontWeight: "700", color: "#3d5a4e", marginTop: 4 },
  text: { fontSize: 16, lineHeight: 22, color: "#1c362e" },
  muted: { fontSize: 14, lineHeight: 20, color: "#6c7f77" },
  status: { fontSize: 15, color: "#2a6b52", fontWeight: "600" },
  error: { fontSize: 16, color: "#972e20" },
  row: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  between: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  entry: {
    gap: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: "#e3e9e1",
    borderRadius: 14,
    backgroundColor: "#fbfcf9",
  },
  done: { textDecorationLine: "line-through", color: "#6c7f77" },
  input: {
    color: "#1c362e",
    fontSize: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: "#789384",
    borderRadius: 10,
  },
  multiline: { minHeight: 110, textAlignVertical: "top" },
  notice: {
    gap: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: "#fff6df",
    borderWidth: 1,
    borderColor: "#ecd9a2",
  },
  button: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    minHeight: 44,
    justifyContent: "center",
  },
  plain: { backgroundColor: "#e1f0df" },
  primary: { backgroundColor: "#21553f" },
  danger: { backgroundColor: "#972e20" },
  selected: { backgroundColor: "#b4debf" },
  disabled: { opacity: 0.55 },
  buttonText: {
    fontSize: 15,
    fontWeight: "600",
    textAlign: "center",
    color: "#1c362e",
  },
  light: { color: "white" },
  cell: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: "#f1f4ee",
    alignItems: "center",
    justifyContent: "center",
  },
  checked: { backgroundColor: "#21553f" },
});
