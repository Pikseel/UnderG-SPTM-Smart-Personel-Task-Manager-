import { Modal, Text, TextInput, View, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { requireOptionalNativeModule } from "expo";
import type { ScreenProps } from "../../../../packages/client-core";
import {
  useEntries,
  modes,
  choices,
} from "../../../../packages/client-core/inbox";
import { Button, Card, Feedback, ui } from "./ui";
const speech = requireOptionalNativeModule<{
  available: () => boolean;
  listen: () => Promise<string>;
}>("SptmSpeech");
export function TasksScreen(props: ScreenProps) {
  return <Entries {...props} taskList />;
}
export function InboxScreen(props: ScreenProps) {
  return <Entries {...props} taskList={false} />;
}
function Entries(props: ScreenProps & { taskList: boolean }) {
  const c = useEntries(props, props.taskList);
  const { form, busy } = c;
  const mission = c.main ? (
    <Card title="Ana misyonum">
      <Text style={ui.text}>{c.main}</Text>
    </Card>
  ) : (
    <Button
      title="Önce misyonunu yaz"
      onPress={() => {
        c.close();
        props.navigate("mission");
      }}
    />
  );
  return (
    <View style={ui.screen}>
      <View style={ui.between}>
        <Text style={ui.title}>
          {props.taskList ? "Aktif görevler" : "Hızlı kayıt"}
        </Text>
        <Button title="Yenile" disabled={busy} onPress={c.refresh} />
      </View>
      {!form && <Feedback {...c} />}
      {props.taskList ? (
        <>
          {mission}
          <Button
            title="+ Görev"
            disabled={busy || !c.main}
            kind="primary"
            onPress={() => c.open("task")}
          />
          {!c.tasks.length && !busy && (
            <Text style={ui.muted}>Henüz aktif bir görev yok.</Text>
          )}
          {c.tasks.map((t) => (
            <Card key={t.id} title={t.title}>
              <Text style={ui.muted}>{t.details}</Text>
            </Card>
          ))}
        </>
      ) : (
        <>
          <Card title="Aklında ne var?">
            <TextInput
              accessibilityLabel="Hızlı kayıt"
              style={ui.input}
              value={c.text}
              maxLength={200}
              editable={!busy}
              onChangeText={c.edit}
              onSubmitEditing={() => c.capture()}
              placeholder="Sunum taslağını hazırla"
              placeholderTextColor="#64756b"
            />
            <View style={ui.row}>
              <Button
                title="Ekle"
                kind="primary"
                disabled={busy || !c.text.trim()}
                onPress={() => c.capture()}
              />
              {speech?.available() ? (
                <Button
                  title="Konuş ve kaydet"
                  disabled={busy}
                  onPress={() => c.capture(() => speech.listen())}
                />
              ) : null}
            </View>
          </Card>
          <Text style={ui.subtitle}>Bekleyenler ({c.inbox.length})</Text>
          {!c.inbox.length && !busy && (
            <Text style={ui.muted}>Gelen kutun boş.</Text>
          )}
          {c.inbox.map((i) => (
            <Card key={i.id} title={i.text}>
              <Text style={ui.muted}>{i.when}</Text>
              <View style={ui.row}>
                {choices.map((mode) => (
                  <Button
                    key={mode}
                    title={modes[mode]}
                    disabled={busy}
                    kind={mode === "discard" ? "danger" : "plain"}
                    onPress={() => c.open(mode, i)}
                  />
                ))}
              </View>
            </Card>
          ))}
        </>
      )}
      {form && (
        <Modal onRequestClose={c.close} animationType="slide">
          <SafeAreaView style={{ flex: 1, backgroundColor: "#faf9f4" }}>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ padding: 18, gap: 14 }}
            >
              <View style={ui.between}>
                <Text style={ui.title}>
                  {form.mode === "discard"
                    ? "Kayıt silinsin mi?"
                    : modes[form.mode]}
                </Text>
                <Button title="İptal" disabled={busy} onPress={c.close} />
              </View>
              {form.mode === "task" && mission}
              {form.item && <Text style={ui.text}>{form.item.text}</Text>}
              {c.fields.map((field) => (
                <View key={field.key} style={{ gap: 6 }}>
                  <Text style={ui.subtitle}>
                    {field.label}
                    {field.key === "date"
                      ? " (YYYY-AA-GG)"
                      : field.key === "start" || field.key === "end"
                        ? " (SS:DD)"
                        : ""}
                  </Text>
                  {field.options ? (
                    <View style={ui.row}>
                      {field.options.map((o) => (
                        <Button
                          key={o.id}
                          title={o.label}
                          disabled={busy}
                          kind={form[field.key] === o.id ? "selected" : "plain"}
                          onPress={() => c.change(field.key, o.id)}
                        />
                      ))}
                    </View>
                  ) : (
                    <TextInput
                      style={ui.input}
                      accessibilityLabel={field.label}
                      editable={!busy}
                      value={form[field.key]}
                      maxLength={field.max}
                      onChangeText={(s) => c.change(field.key, s)}
                    />
                  )}
                </View>
              ))}
              {form.preview && (
                <Card title="Bu notun üzerine yazılacak">
                  <Text style={ui.text}>{form.preview.text}</Text>
                </Card>
              )}
              {form.preview === null && (
                <Text style={ui.muted}>Seçilen günde kayıtlı not yok.</Text>
              )}
              <Feedback error={c.error} busy={busy} status="" />
              <Button
                title={c.submit}
                kind={
                  form.mode === "discard" || form.preview ? "danger" : "primary"
                }
                disabled={busy || (form.mode === "task" && !c.main)}
                onPress={c.save}
              />
            </ScrollView>
          </SafeAreaView>
        </Modal>
      )}
    </View>
  );
}
