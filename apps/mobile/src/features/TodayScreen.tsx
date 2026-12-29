import { Text, TextInput, View } from "react-native";
import { useMissionText } from "../../../../packages/client-core/inbox";
import type { ScreenProps } from "../../../../packages/client-core";
import {
  classes,
  classLabels,
  formatDay,
  formatDue,
  formatTime,
  useDailyPlan,
} from "../../../../packages/client-core/planning";
import { Button, Card, Feedback, ui } from "./ui";

// DailyPlanView on Android (FR-36–FR-46).
export function TodayScreen(props: ScreenProps) {
  const d = useDailyPlan(props);
  const mission = useMissionText(props);
  const zone = props.session.timeZone;
  const entries = d.plan?.entries ?? [];
  return (
    <View style={ui.screen}>
      {mission ? (
        <Card title="Ana misyonum">
          <Text style={ui.text}>{mission}</Text>
        </Card>
      ) : null}
      <Card>
        <View style={ui.between}>
          <Button title="‹" label="Önceki gün" onPress={() => d.shift(-1)} />
          <Text
            style={[
              ui.text,
              { flex: 1, textAlign: "center", fontWeight: "700" },
            ]}
          >
            {formatDay(d.date)}
          </Text>
          <Button title="›" label="Sonraki gün" onPress={() => d.shift(1)} />
        </View>
        <View style={ui.row}>
          {d.date !== d.today ? (
            <Button title="Bugün" onPress={() => d.setDate(d.today)} />
          ) : null}
          <Button title="Yenile" disabled={d.busy} onPress={d.refresh} />
        </View>
        {!d.editable ? (
          <Text style={ui.muted}>
            Geçmiş bir günü görüntülüyorsun; liste ve öncelikler salt okunur.
          </Text>
        ) : null}
        <Feedback busy={d.busy} error={d.error} status={d.status} />
        {d.warning ? (
          <View style={ui.notice} accessibilityRole="alert">
            <Text style={ui.text}>
              Bitmemiş A görevlerin var. Yine de bu görevi tamamlamak istiyor
              musun?
            </Text>
            <View style={ui.row}>
              <Button title="Vazgeç" onPress={d.dismissWarning} />
              <Button
                title="Evet, tamamla"
                kind="primary"
                onPress={() => d.complete(d.warning!, true)}
              />
            </View>
          </View>
        ) : null}
      </Card>

      {d.suggestions.length ? (
        <Card title="Öncelik önerileri">
          <Text style={ui.muted}>
            Öneriler, sen kabul edene kadar listeni değiştirmez.
          </Text>
          {d.suggestions.map((s) => (
            <View key={s.taskId} style={ui.entry}>
              <Text style={ui.text}>{d.taskTitle(s.taskId)}</Text>
              <Text style={ui.muted}>{s.reason}</Text>
              <View style={ui.row}>
                <Button title="Reddet" onPress={() => d.rejectSuggestion(s)} />
                <Button
                  title="Kabul et"
                  kind="primary"
                  disabled={d.busy}
                  onPress={() => d.acceptSuggestion(s)}
                />
              </View>
            </View>
          ))}
        </Card>
      ) : null}

      <Card title="Görev listesi">
        {!entries.length && !d.busy ? (
          <Text style={ui.muted}>Bu gün için listede görev yok.</Text>
        ) : null}
        {[...classes, null].map((cls) => {
          const group = entries.filter((e) => e.priorityClass === cls);
          if (!group.length) return null;
          return (
            <View key={cls ?? "none"} style={{ gap: 8 }}>
              <Text style={ui.subtitle}>
                {cls ? classLabels[cls] : "Sınıflandırılmamış"}
              </Text>
              {group.map((e, i) => {
                const done = e.task.status === "COMPLETED";
                const meta = [
                  e.carriedOver && "Önceki günden devredildi",
                  e.task.archived && "Arşivlendi",
                  e.task.dueDateTime &&
                    "Son tarih " + formatDue(e.task.dueDateTime, zone),
                ].filter(Boolean);
                return (
                  <View key={e.id} style={ui.entry}>
                    <Text style={[ui.text, done && ui.done]}>
                      {cls ? cls + (e.rank ?? "") + " · " : ""}
                      {e.task.title}
                    </Text>
                    {meta.length ? (
                      <Text style={ui.muted}>{meta.join(" · ")}</Text>
                    ) : null}
                    {d.editable && !e.task.archived ? (
                      <View style={ui.row}>
                        {classes.map((c) => (
                          <Button
                            key={c}
                            title={c}
                            label={e.task.title + " için " + classLabels[c]}
                            kind={e.priorityClass === c ? "selected" : "plain"}
                            disabled={d.busy || e.priorityClass === c}
                            onPress={() =>
                              d.prioritize(e, c, d.nextRank(c, e.id))
                            }
                          />
                        ))}
                        {cls ? (
                          <>
                            <Button
                              title="↑"
                              label="Yukarı taşı"
                              disabled={d.busy || i === 0}
                              onPress={() => d.move(e, -1)}
                            />
                            <Button
                              title="↓"
                              label="Aşağı taşı"
                              disabled={d.busy || i === group.length - 1}
                              onPress={() => d.move(e, 1)}
                            />
                          </>
                        ) : null}
                        {!done ? (
                          <Button
                            title="Tamamla"
                            disabled={d.busy}
                            onPress={() => d.complete(e)}
                          />
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          );
        })}
        {d.editable ? (
          d.tasks === null ? (
            <Text style={ui.muted}>
              Görev listesi hizmeti açıldığında buradan görev ekleyebilirsin.
            </Text>
          ) : (
            <View style={{ gap: 8 }}>
              <Text style={ui.subtitle}>Listeye ekle</Text>
              {d.candidates.length ? (
                d.candidates
                  .slice(0, 20)
                  .map((t) => (
                    <Button
                      key={t.id}
                      title={"+ " + t.title}
                      disabled={d.busy}
                      onPress={() => d.addTask(t.id)}
                    />
                  ))
              ) : (
                <Text style={ui.muted}>Eklenebilecek açık görev yok.</Text>
              )}
            </View>
          )
        ) : null}
      </Card>

      <Card title="Randevular">
        {d.plan?.appointments.length ? (
          d.plan.appointments.map((a) => (
            <View key={a.id} style={ui.entry}>
              <Text style={ui.text}>{a.title}</Text>
              <Text style={ui.muted}>
                {formatTime(a.start, zone)}–{formatTime(a.end, zone)}
                {a.location ? " · " + a.location : ""}
              </Text>
            </View>
          ))
        ) : (
          <Text style={ui.muted}>Bu gün için randevu yok.</Text>
        )}
      </Card>

      <Card title="Günün notu">
        <TextInput
          accessibilityLabel="Günün notu"
          multiline
          maxLength={20000}
          style={[ui.input, ui.multiline]}
          value={d.note}
          onChangeText={d.setNote}
        />
        <Button
          title="Notu kaydet"
          kind="primary"
          disabled={d.busy || d.note === (d.plan?.note?.text ?? "")}
          onPress={d.saveNote}
        />
      </Card>
    </View>
  );
}
