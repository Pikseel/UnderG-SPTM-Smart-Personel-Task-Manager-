import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import type { ScreenProps } from "../../../../packages/client-core";
import { useHabits } from "../../../../packages/client-core/planning";
import { Button, Card, Feedback, ui } from "./ui";

const monthName = (month: string) =>
  new Intl.DateTimeFormat("tr-TR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(month + "-01T00:00:00Z"));

// HabitTrackerView on Android (FR-59–FR-63).
export function HabitsScreen(props: ScreenProps) {
  const h = useHabits(props);
  const e = h.editing;
  return (
    <View style={ui.screen}>
      <Card>
        <View style={ui.between}>
          <Button
            title="‹"
            label="Önceki ay"
            onPress={() => h.shiftMonth(-1)}
          />
          <Text style={[ui.text, { fontWeight: "700" }]}>
            {monthName(h.month)}
          </Text>
          <Button
            title="›"
            label="Sonraki ay"
            onPress={() => h.shiftMonth(1)}
          />
        </View>
        <Button title="Yeni alışkanlık" kind="primary" onPress={h.startNew} />
        <Feedback busy={h.busy} error={h.error} status={h.status} />
      </Card>

      {e ? (
        <Card
          title={e.data.updatedAt ? "Alışkanlığı düzenle" : "Yeni alışkanlık"}
        >
          <Text style={ui.text}>Ad</Text>
          <TextInput
            accessibilityLabel="Ad"
            maxLength={120}
            style={ui.input}
            value={e.data.name}
            onChangeText={(name) => h.change({ name })}
          />
          <View style={ui.row}>
            <Button
              title="Kazanılacak"
              kind={e.data.type === "BUILD" ? "selected" : "plain"}
              onPress={() => h.change({ type: "BUILD" })}
            />
            <Button
              title="Bırakılacak"
              kind={e.data.type === "QUIT" ? "selected" : "plain"}
              onPress={() => h.change({ type: "QUIT" })}
            />
          </View>
          <Text style={ui.text}>Haftada hedef gün</Text>
          <View style={ui.row}>
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <Button
                key={n}
                title={n === 7 ? "Her gün" : String(n)}
                kind={e.data.targetDaysPerWeek === n ? "selected" : "plain"}
                onPress={() => h.change({ targetDaysPerWeek: n })}
              />
            ))}
          </View>
          <Text style={ui.text}>Başlangıç (YYYY-AA-GG)</Text>
          <TextInput
            accessibilityLabel="Başlangıç"
            style={ui.input}
            autoCorrect={false}
            value={e.data.startDate}
            onChangeText={(startDate) => h.change({ startDate })}
          />
          <Text style={ui.text}>Hatırlatma saati (SS:DD, isteğe bağlı)</Text>
          <TextInput
            accessibilityLabel="Hatırlatma saati"
            style={ui.input}
            autoCorrect={false}
            keyboardType="numbers-and-punctuation"
            value={e.data.reminderTime ?? ""}
            onChangeText={(t) => h.change({ reminderTime: t || null })}
          />
          <View style={ui.row}>
            <Button title="Vazgeç" onPress={h.cancel} />
            <Button
              title="Kaydet"
              kind="primary"
              disabled={h.busy || !e.data.name.trim()}
              onPress={h.save}
            />
          </View>
        </Card>
      ) : null}

      {h.deleting ? (
        <View style={ui.notice} accessibilityRole="alert">
          <Text style={ui.text}>
            “{h.deleting.name}” ve tüm işaretleri kalıcı olarak silinecek. Bu
            işlem geri alınamaz.
          </Text>
          <View style={ui.row}>
            <Button title="Vazgeç" onPress={() => h.setDeleting(null)} />
            <Button
              title="Evet, sil"
              kind="danger"
              disabled={h.busy}
              onPress={() => h.remove(h.deleting!)}
            />
          </View>
        </View>
      ) : null}

      <Card title="Aylık tablo">
        {!h.grid.habits.length ? (
          <Text style={ui.muted}>Bu ay izlenen alışkanlık yok.</Text>
        ) : null}
        {h.grid.habits.map((habit) => {
          const rate = h.rate(habit);
          return (
            <View key={habit.id} style={ui.entry}>
              <View style={ui.between}>
                <Text style={[ui.text, { flex: 1, fontWeight: "600" }]}>
                  {habit.name}
                </Text>
                <Text style={ui.muted}>{rate === null ? "–" : "%" + rate}</Text>
              </View>
              <Text style={ui.muted}>
                {habit.type === "QUIT" ? "Bırakılacak" : "Kazanılacak"} ·{" "}
                {habit.targetDaysPerWeek === 7
                  ? "her gün"
                  : "haftada " + habit.targetDaysPerWeek}
                {habit.reminderTime ? " · " + habit.reminderTime : ""}
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={[ui.row, { flexWrap: "nowrap" }]}>
                  {h.days.map((d) => {
                    const c = h.check(habit.id, d);
                    const allowed = d >= habit.startDate && d <= h.today;
                    return (
                      <Pressable
                        key={d}
                        accessibilityRole="checkbox"
                        accessibilityLabel={habit.name + " " + d}
                        accessibilityState={{
                          checked: !!c?.done,
                          disabled: !allowed || h.busy,
                        }}
                        disabled={!allowed || h.busy}
                        onPress={() => h.toggle(habit.id, d)}
                        style={[
                          ui.cell,
                          c?.done && ui.checked,
                          !allowed && ui.disabled,
                        ]}
                      >
                        <Text style={[ui.muted, c?.done && ui.light]}>
                          {Number(d.slice(8))}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>
              <View style={ui.row}>
                <Button title="Düzenle" onPress={() => h.edit(habit)} />
                <Button title="Sil" onPress={() => h.setDeleting(habit)} />
              </View>
            </View>
          );
        })}
        <Text style={ui.muted}>
          İşaret, o gün hedefe uyduğunu gösterir: kazanılacak alışkanlıkta
          yaptığını, bırakılacak alışkanlıkta uzak durduğunu.
        </Text>
      </Card>
    </View>
  );
}
