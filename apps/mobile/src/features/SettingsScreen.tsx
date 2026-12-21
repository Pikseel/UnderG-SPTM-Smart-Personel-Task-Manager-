import {
  View,
  Text,
  TextInput,
  Switch,
  Pressable,
  StyleSheet,
} from "react-native";
import { StorageAccessFramework as SAF } from "expo-file-system/legacy";
import type { ScreenProps } from "../../../../packages/client-core";
import {
  fields,
  days,
  useSettings,
} from "../../../../packages/client-core/settings";

export function SettingsScreen(props: ScreenProps) {
  const s = useSettings(props, async (file) => {
    const permission = await SAF.requestDirectoryPermissionsAsync();
    if (!permission.granted) return false;
    const path = await SAF.createFileAsync(
      permission.directoryUri,
      "sptm-" + file.exportedAt.slice(0, 10),
      "application/json",
    );
    await SAF.writeAsStringAsync(path, JSON.stringify(file, null, 2));
    return true;
  });
  function button(
    title: string,
    action: () => void,
    disabled = false,
    danger = false,
  ) {
    return (
      <Pressable
        accessibilityRole="button"
        disabled={s.busy || disabled}
        onPress={action}
        style={[
          styles.button,
          danger && styles.danger,
          (s.busy || disabled) && styles.disabled,
        ]}
      >
        <Text style={styles.action}>{title}</Text>
      </Pressable>
    );
  }
  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.title}>
        Planlama ve hatırlatmalar
      </Text>
      {s.form &&
        fields.map(([key, label, type]) => (
          <View key={key} style={styles.row}>
            <Text style={styles.label}>{label}</Text>
            {type === "day" ? (
              <View style={styles.days}>
                {days.map((day, i) => {
                  const selected = Number(s.form?.weeklyReviewDay) === i + 1;
                  return (
                    <Pressable
                      key={day}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      disabled={s.busy}
                      style={[styles.day, selected && styles.selected]}
                      onPress={() => s.set(key, String(i + 1))}
                    >
                      <Text style={styles.label}>{day}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <TextInput
                style={styles.input}
                accessibilityLabel={label}
                editable={!s.busy}
                keyboardType={type === "number" ? "number-pad" : "default"}
                autoCorrect={false}
                autoCapitalize="none"
                value={s.form![key]}
                onChangeText={(value) => s.set(key, value)}
              />
            )}
          </View>
        ))}
      {s.switches.map(({ key, label, value, toggle }) => (
        <View style={styles.switchRow} key={key}>
          <Text style={[styles.label, { flex: 1 }]}>{label}</Text>
          <Switch
            accessibilityLabel={label}
            disabled={s.busy}
            value={value}
            onValueChange={toggle}
          />
        </View>
      ))}
      {button("Kaydet", s.save, !s.dirty)}
      {button("Yenile", s.refresh)}
      {s.busy ? <Text style={styles.label}>İşleniyor…</Text> : null}
      {s.status ? (
        <Text accessibilityLiveRegion="polite" style={styles.label}>
          {s.status}
        </Text>
      ) : null}
      {s.error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {s.error}
        </Text>
      ) : null}
      <Text accessibilityRole="header" style={styles.title}>
        Hesap ve veriler
      </Text>
      <Text style={styles.label}>
        JSON dosyası kişisel notlarını ve planlarını içerir. Güvenli bir klasör
        seç.
      </Text>
      {button("Verilerimi indir", s.exportData, !s.form)}
      {s.confirming ? (
        <View style={styles.row}>
          <Text accessibilityRole="alert" style={styles.error}>
            Hesabın, planların ve tüm notların kalıcı olarak silinecek. Bu
            işlemi geri alamazsın.
          </Text>
          {button("Vazgeç", () => s.setConfirming(false))}
          {button("Evet, kalıcı olarak sil", s.remove, false, true)}
        </View>
      ) : (
        button(
          "Hesabımı ve verilerimi sil",
          () => s.setConfirming(true),
          !s.form,
          true,
        )
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  panel: { gap: 16, padding: 18, backgroundColor: "white", borderRadius: 18 },
  row: { gap: 8 },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontSize: 21, fontWeight: "700", color: "#1c362e" },
  label: { fontSize: 16, lineHeight: 22, color: "#1c362e" },
  input: {
    color: "#1c362e",
    fontSize: 17,
    padding: 12,
    borderWidth: 1,
    borderColor: "#789384",
    borderRadius: 10,
  },
  days: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  day: { padding: 12, borderRadius: 10, backgroundColor: "#f5f5ef" },
  selected: { backgroundColor: "#b4debf" },
  button: { padding: 14, backgroundColor: "#21553f", borderRadius: 10 },
  action: {
    fontSize: 16,
    textAlign: "center",
    fontWeight: "600",
    color: "white",
  },
  danger: { backgroundColor: "#972e20" },
  error: { fontSize: 16, color: "#972e20" },
  disabled: { opacity: 0.6 },
});
