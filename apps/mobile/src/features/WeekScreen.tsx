import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import type { ScreenProps } from "../../../../packages/client-core";
import {
  formatDay,
  formatMinutes,
  retroFields,
  totalMinutes,
  useWeek,
} from "../../../../packages/client-core/planning";
import { Button, Card, Feedback, ui } from "./ui";

const short = (d: string) =>
  formatDay(d, { weekday: "short", day: "numeric", month: "short" });

// WeeklyPlanView and WeeklyReviewView on Android (FR-64–FR-71).
export function WeekScreen(props: ScreenProps) {
  const w = useWeek(props);
  const [role, setRole] = useState("");
  const s = w.summary;
  return (
    <View style={ui.screen}>
      <Card>
        <View style={ui.between}>
          <Button title="‹" label="Önceki hafta" onPress={() => w.shift(-1)} />
          <Text style={[ui.text, { fontWeight: "700" }]}>
            {short(w.week)} – {short(w.days[6])}
          </Text>
          <Button title="›" label="Sonraki hafta" onPress={() => w.shift(1)} />
        </View>
        <Feedback busy={w.busy} error={w.error} status={w.status} />
      </Card>

      <Card title="Haftanın özeti">
        <Text style={ui.text}>Tamamlanan görev: {s?.completed ?? "–"}</Text>
        <Text style={ui.text}>Kalan görev: {s?.remaining ?? "–"}</Text>
        <Text style={ui.text}>Devredilen giriş: {s?.carriedOver ?? "–"}</Text>
        <Text style={ui.text}>
          Alışkanlık işareti:{" "}
          {s ? s.habits.checks.filter((c) => c.done).length : "–"}
        </Text>
        <Text style={ui.text}>
          Kayıtlı süre: {s ? formatMinutes(totalMinutes(s)) : "–"}
        </Text>
        {s?.timeByMission.length ? (
          <Text style={ui.subtitle}>Misyonlara göre süre</Text>
        ) : null}
        {s?.timeByMission.map((m) => (
          <View key={m.missionId} style={ui.between}>
            <Text style={[ui.text, { flex: 1 }]}>{m.title}</Text>
            <Text style={ui.text}>{formatMinutes(m.minutes)}</Text>
          </View>
        ))}
      </Card>

      <Card title="Anahtar görevler">
        {!w.keyTasks.length ? (
          <Text style={ui.muted}>Bu hafta için anahtar görev yok.</Text>
        ) : null}
        {w.keyTasks.map((k) => (
          <View key={k.taskId} style={ui.entry}>
            <Text style={ui.text}>{w.title(k.taskId)}</Text>
            <Text style={ui.muted}>
              {w.roleName(k.roleId)}
              {k.plannedDate ? " · " + short(k.plannedDate) : ""}
            </Text>
            <View style={ui.row}>
              <Button
                title="Gün yok"
                kind={!k.plannedDate ? "selected" : "plain"}
                onPress={() => w.planOn(k.taskId, "")}
              />
              {w.days
                .filter((d) => d >= w.today)
                .map((d) => (
                  <Button
                    key={d}
                    title={short(d)}
                    kind={k.plannedDate === d ? "selected" : "plain"}
                    onPress={() => w.planOn(k.taskId, d)}
                  />
                ))}
              <Button title="Çıkar" onPress={() => w.removeKeyTask(k.taskId)} />
            </View>
          </View>
        ))}
        {w.roles && w.tasks ? (
          <View style={{ gap: 8 }}>
            <Text style={ui.subtitle}>Rol seç</Text>
            <View style={ui.row}>
              {w.roles.map((r) => (
                <Button
                  key={r.id}
                  title={r.name}
                  kind={role === r.id ? "selected" : "plain"}
                  onPress={() => setRole(r.id)}
                />
              ))}
            </View>
            <Text style={ui.subtitle}>Görev ekle</Text>
            {w.candidates.slice(0, 20).map((t) => (
              <Button
                key={t.id}
                title={"+ " + t.title}
                disabled={!role}
                onPress={() => w.addKeyTask(t.id, role)}
              />
            ))}
          </View>
        ) : (
          <Text style={ui.muted}>
            Roller ve görevler hizmeti açıldığında buradan anahtar görev
            ekleyebilirsin.
          </Text>
        )}
        <Text style={ui.muted}>
          Gün seçilen anahtar görevler, kaydettiğinde o günün listesine bir kez
          eklenir.
        </Text>
        <Button
          title="Planı kaydet"
          kind="primary"
          disabled={w.busy || !w.dirty}
          onPress={w.savePlan}
        />
      </Card>

      {w.suggestions.length ? (
        <Card title="Gelecek hafta için öneriler">
          <Text style={ui.muted}>
            Öneriler, sen kabul edene kadar planı değiştirmez. Kabul için önce
            yukarıdan rol seç.
          </Text>
          {w.suggestions.map((x) => (
            <View key={x.taskId} style={ui.entry}>
              <Text style={ui.text}>{w.title(x.taskId)}</Text>
              <Text style={ui.muted}>{x.reason}</Text>
              <View style={ui.row}>
                <Button title="Reddet" onPress={() => w.rejectSuggestion(x)} />
                <Button
                  title="Kabul et"
                  kind="primary"
                  disabled={!role}
                  onPress={() => w.acceptSuggestion(x, role)}
                />
              </View>
            </View>
          ))}
        </Card>
      ) : null}

      <Card title="Haftalık değerlendirme">
        {retroFields.map(([key, label]) => (
          <View key={key} style={{ gap: 6 }}>
            <Text style={ui.text}>{label}</Text>
            <TextInput
              accessibilityLabel={label}
              multiline
              maxLength={20000}
              style={[ui.input, ui.multiline]}
              value={w.form[key]}
              onChangeText={(v) => w.setAnswer(key, v)}
            />
          </View>
        ))}
        <Button
          title="Değerlendirmeyi kaydet"
          kind="primary"
          disabled={w.busy}
          onPress={w.saveReview}
        />
        <Button
          title="Misyonumu yeniden gözden geçir"
          onPress={w.openMission}
        />
      </Card>
    </View>
  );
}
