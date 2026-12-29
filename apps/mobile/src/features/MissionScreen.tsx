import { Modal, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { ScreenProps } from "../../../../packages/client-core";
import {
  useMissionBoard,
  type BoardAction,
} from "../../../../packages/client-core/mission";
import { Button, Card, Feedback, ui } from "./ui";

export function MissionScreen(props: ScreenProps) {
  const board = useMissionBoard(props);
  const { editor, busy } = board;
  function actions(list: BoardAction[]) {
    return list.length ? (
      <View style={ui.row}>
        {list.map((action) => (
          <Button
            key={action.title}
            title={action.title}
            disabled={busy}
            onPress={action.press}
            kind={action.primary ? "primary" : "plain"}
          />
        ))}
      </View>
    ) : null;
  }
  return (
    <View style={ui.screen}>
      <View style={ui.between}>
        <Text style={ui.title}>Vizyon panosu</Text>
        <Button title="Yenile" disabled={busy} onPress={board.refresh} />
      </View>
      {!editor && <Feedback {...board} />}
      {board.ready &&
        board.sections.map((section) => (
          <Card title={section.title} key={section.key}>
            {section.items.length === 0 ? (
              <Text style={ui.muted}>{section.empty}</Text>
            ) : (
              section.items.map((item) => (
                <View
                  key={item.id}
                  style={[
                    { gap: 7, paddingVertical: 6 },
                    item.depth
                      ? {
                          marginLeft: Math.min(4, item.depth) * 10,
                          borderLeftWidth: 2,
                          paddingLeft: 10,
                          borderColor: "#c6dbca",
                        }
                      : null,
                  ]}
                >
                  <Text style={[ui.text, { fontWeight: "600" }]}>
                    {item.title}
                  </Text>
                  {item.description ? (
                    <Text style={ui.text}>{item.description}</Text>
                  ) : null}
                  {item.detail ? (
                    <Text style={ui.muted}>{item.detail}</Text>
                  ) : null}
                  {actions(item.actions)}
                </View>
              ))
            )}
            {actions(section.actions)}
          </Card>
        ))}
      {editor && (
        <Modal visible onRequestClose={board.close} animationType="slide">
          <SafeAreaView style={{ flex: 1, backgroundColor: "#faf9f4" }}>
            <View style={[ui.between, { padding: 16 }]}>
              <Text accessibilityRole="header" style={[ui.title, { flex: 1 }]}>
                {board.title}
              </Text>
              <Button
                title={editor.kind === "history" ? "Kapat" : "İptal"}
                onPress={board.close}
                disabled={busy}
              />
            </View>
            <ScrollView
              key={editor.kind}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ padding: 16, gap: 16 }}
            >
              {editor.draft ? (
                <Text style={ui.text}>
                  Taslağı düzenleyebilirsin. Kaydettiğinde ana misyonun
                  güncellenir.
                </Text>
              ) : null}
              {editor.kind === "history" ? (
                <>
                  <Card title="Şu anki misyon">
                    <Text style={ui.text}>{editor.text}</Text>
                  </Card>
                  {board.history.length === 0 ? (
                    <Text style={ui.muted}>Henüz önceki bir sürüm yok.</Text>
                  ) : (
                    board.history.map((h) => (
                      <Card key={h.id} title={h.date}>
                        <Text style={ui.text}>{h.text}</Text>
                      </Card>
                    ))
                  )}
                </>
              ) : board.confirming ? (
                <Card>
                  <Text style={ui.text}>
                    “{editor.name || editor.text}” kaydını
                    {editor.kind === "sub" ? " geçmişiyle birlikte" : ""} kalıcı
                    olarak silmek istiyor musun?
                  </Text>
                  <Button
                    title="Kalıcı olarak sil"
                    kind="danger"
                    disabled={busy}
                    onPress={board.remove}
                  />
                  <Button
                    title="Vazgeç"
                    disabled={busy}
                    onPress={() => board.confirm(false)}
                  />
                </Card>
              ) : (
                <>
                  {board.controls.map((f) => (
                    <View key={f.key} style={{ gap: 8 }}>
                      <Text style={ui.subtitle}>{f.label}</Text>
                      {f.options ? (
                        <View style={ui.row}>
                          {f.options.map((o) => (
                            <Button
                              key={o.id}
                              title={o.label}
                              disabled={busy}
                              kind={
                                editor[f.key] === o.id ? "selected" : "plain"
                              }
                              onPress={() => board.change(f.key, o.id)}
                            />
                          ))}
                        </View>
                      ) : (
                        <TextInput
                          value={editor[f.key]}
                          accessibilityLabel={f.label}
                          multiline={f.long}
                          editable={!busy}
                          maxLength={f.max}
                          placeholder={
                            f.key === "targetDate" ? "YYYY-AA-GG" : undefined
                          }
                          placeholderTextColor="#6c7f77"
                          style={[ui.input, f.long && ui.multiline]}
                          onChangeText={(v) => board.change(f.key, v)}
                        />
                      )}
                    </View>
                  ))}
                  <Button
                    title={board.submit}
                    kind="primary"
                    onPress={board.save}
                    disabled={busy}
                  />
                  {board.canDelete ? (
                    <Button
                      title="Sil"
                      kind="danger"
                      disabled={busy}
                      onPress={() => board.confirm(true)}
                    />
                  ) : null}
                </>
              )}
              <Feedback busy={busy} error={board.error} status="" />
            </ScrollView>
          </SafeAreaView>
        </Modal>
      )}
    </View>
  );
}
