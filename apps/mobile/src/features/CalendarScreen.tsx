import { useState } from "react";
import { Pressable, Switch, Text, TextInput, View } from "react-native";
import {
  GoogleSignin,
  isSuccessResponse,
} from "@react-native-google-signin/google-signin";
import type { ScreenProps } from "../../../../packages/client-core";
import type { Appointment, Frequency } from "../../../../packages/contracts";
import {
  dayNames,
  mainMissionText,
  outcomeLabels,
  syncLabels,
  timeLabel,
  useCalendar,
  useNotifications,
  viewLabels,
  type AppointmentForm,
  type CalendarState,
  type CalendarView,
} from "../../../../packages/client-core/calendar";
import { formatDay } from "../../../../packages/client-core/planning";
import { androidPush } from "./push";
import { Button, Card, Feedback, ui } from "./ui";

const webClientId = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID;
const calendarScope = "https://www.googleapis.com/auth/calendar.events";
// Sign-in and calendar access are separate permissions: offline access is requested only here.
async function authorize() {
  try {
    GoogleSignin.configure({
      webClientId,
      offlineAccess: true,
      forceCodeForRefreshToken: true,
      scopes: [calendarScope],
    });
    const result = await GoogleSignin.signIn();
    return isSuccessResponse(result) ? result.data.serverAuthCode : null;
  } finally {
    GoogleSignin.configure({ webClientId });
  }
}
const stamp = (instant: string, timeZone: string) =>
  new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  }).format(new Date(instant));

// CalendarView on Android (FR-47–FR-58, FR-83).
export function CalendarScreen(props: ScreenProps) {
  const c = useCalendar(props);
  return (
    <View style={ui.screen}>
      <Card>
        <View style={ui.between}>
          <Button title="‹" label="Önceki" onPress={() => c.shift(-1)} />
          <Text
            style={[
              ui.text,
              { fontWeight: "700", flex: 1, textAlign: "center" },
            ]}
          >
            {c.heading}
          </Text>
          <Button title="›" label="Sonraki" onPress={() => c.shift(1)} />
        </View>
        <View style={ui.row}>
          {(Object.keys(viewLabels) as CalendarView[]).map((v) => (
            <Button
              key={v}
              title={viewLabels[v]}
              kind={v === c.view ? "selected" : "plain"}
              onPress={() => c.setView(v)}
            />
          ))}
          <Button title="Bugün" onPress={() => c.setDate(c.today)} />
          <Button title="Yenile" disabled={c.busy} onPress={c.refresh} />
        </View>
        <Button
          title="Yeni randevu"
          kind="primary"
          onPress={() => c.startNew()}
        />
        <Feedback busy={c.busy} error={c.error} status={c.status} />
      </Card>

      {c.notices.map((n) => (
        <View key={n.id} style={ui.notice}>
          <Text style={ui.text}>
            {n.title}: {outcomeLabels[n.outcome]}
          </Text>
          {n.replaced ? (
            <Text style={ui.muted}>
              Değiştirilen sürüm: {n.replaced.title},{" "}
              {stamp(n.replaced.start, c.zone)}
            </Text>
          ) : null}
          <View style={ui.row}>
            {n.outcome === "UNRESOLVED" ? (
              <>
                <Button
                  title="Randevuyu koru"
                  disabled={c.busy}
                  onPress={() => c.resolve(n, "LOCAL")}
                />
                <Button
                  title="Buradan da sil"
                  kind="danger"
                  disabled={c.busy}
                  onPress={() => c.resolve(n, "REMOTE")}
                />
              </>
            ) : (
              <Button
                title="Tamam"
                disabled={c.busy}
                onPress={() => c.dismiss(n)}
              />
            )}
          </View>
        </View>
      ))}

      {c.form ? <AppointmentCard key={c.form.id} c={c} /> : null}
      <Card>{c.view === "month" ? <Month c={c} /> : <Days c={c} />}</Card>
      <Accounts c={c} />
      <NotificationCard
        {...props}
        configured={c.integrations?.notifications ?? false}
      />
    </View>
  );
}

function SyncStatus({ appointment }: { appointment: Appointment }) {
  const state = appointment.syncState;
  if (state === "NONE") return null;
  return (
    <Text
      accessibilityLiveRegion="polite"
      style={
        state === "SYNCED"
          ? ui.status
          : state === "FAILED"
            ? ui.error
            : ui.muted
      }
    >
      {syncLabels[state]}
    </Text>
  );
}
function Entry({
  c,
  a,
  day,
}: {
  c: CalendarState;
  a: Appointment;
  day: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => c.open(a)}
      style={ui.entry}
    >
      <Text style={ui.text}>{a.title}</Text>
      <Text style={ui.muted}>
        {[
          timeLabel(a, day, c.zone),
          a.location,
          a.recurrence && "Tekrarlı",
          a.calendarName,
        ]
          .filter(Boolean)
          .join(" · ")}
      </Text>
      <SyncStatus appointment={a} />
    </Pressable>
  );
}
function Days({ c }: { c: CalendarState }) {
  return c.days.map((d) => {
    const list = c.on(d);
    return (
      <View key={d} style={{ gap: 8 }}>
        {c.view === "week" ? (
          <Text accessibilityRole="header" style={ui.subtitle}>
            {formatDay(d, { weekday: "long", day: "numeric", month: "long" })}
            {d === c.today ? " · Bugün" : ""}
          </Text>
        ) : null}
        {list.map((a) => (
          <Entry key={a.id + a.start} c={c} a={a} day={d} />
        ))}
        {!list.length ? <Text style={ui.muted}>Randevu yok.</Text> : null}
      </View>
    );
  });
}
function Month({ c }: { c: CalendarState }) {
  const cell = { width: "14.28%", alignItems: "center" } as const;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 6 }}>
      {dayNames.map((n) => (
        <View key={n} style={cell}>
          <Text style={ui.muted}>{n}</Text>
        </View>
      ))}
      {c.days.map((d) => {
        const count = c.on(d).length;
        const other = d.slice(0, 7) !== c.date.slice(0, 7);
        return (
          <View key={d} style={cell}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={formatDay(d) + ", " + count + " randevu"}
              onPress={() => {
                c.setDate(d);
                c.setView("day");
              }}
              style={[
                ui.cell,
                { width: 42, height: 46 },
                d === c.today && { borderWidth: 2, borderColor: "#ffce69" },
                other && { opacity: 0.5 },
              ]}
            >
              <Text style={ui.text}>{Number(d.slice(8))}</Text>
              <Text style={{ fontSize: 11, color: "#2a6b52" }}>
                {count ? "● " + count : " "}
              </Text>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

function Field({
  label,
  value,
  onChange,
  ...rest
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  maxLength?: number;
}) {
  return (
    <View style={{ gap: 6, flexGrow: 1 }}>
      <Text style={ui.subtitle}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor="#789384"
        style={ui.input}
        value={value}
        onChangeText={onChange}
        {...rest}
      />
    </View>
  );
}
function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: [string, string][];
  onChange: (v: string) => void;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={ui.subtitle}>{label}</Text>
      <View style={ui.row}>
        {options.map(([key, title]) => (
          <Button
            key={key}
            title={title}
            kind={key === value ? "selected" : "plain"}
            onPress={() => onChange(key)}
          />
        ))}
      </View>
    </View>
  );
}
function AppointmentCard({ c }: { c: CalendarState }) {
  const f = c.form!;
  const a = c.selected;
  const [mission, setMission] = useState("");
  const mainMission = mainMissionText(c.missions);
  const missions = (c.missions ?? []).map(
    (m) => [m.id, m.text.slice(0, 40)] as [string, string],
  );
  const target = mission || f.missionId || missions[0]?.[0] || "";
  const field = (key: keyof AppointmentForm) => (v: string) =>
    c.edit({ [key]: v });
  return (
    <Card title={a ? "Randevuyu düzenle" : "Yeni randevu"}>
      {a?.recurrence ? (
        <Text style={ui.muted}>
          Tekrarlı randevu: değişiklik ve silme bütün seriye uygulanır.
        </Text>
      ) : null}
      <Field
        label="Başlık"
        maxLength={200}
        value={f.title}
        onChange={field("title")}
      />
      <Field
        label="Yer"
        maxLength={300}
        value={f.location}
        onChange={field("location")}
      />
      <View style={ui.between}>
        <Text style={ui.text}>Tüm gün</Text>
        <Switch
          accessibilityLabel="Tüm gün"
          value={f.allDay}
          onValueChange={(allDay) => c.edit({ allDay })}
        />
      </View>
      <View style={ui.row}>
        <Field
          label="Başlangıç günü"
          placeholder="YYYY-AA-GG"
          maxLength={10}
          value={f.startDay}
          onChange={field("startDay")}
        />
        {!f.allDay ? (
          <Field
            label="Başlangıç saati"
            placeholder="SS:DD"
            maxLength={5}
            value={f.startTime}
            onChange={field("startTime")}
          />
        ) : null}
      </View>
      <View style={ui.row}>
        <Field
          label="Bitiş günü"
          placeholder="YYYY-AA-GG"
          maxLength={10}
          value={f.endDay}
          onChange={field("endDay")}
        />
        {!f.allDay ? (
          <Field
            label="Bitiş saati"
            placeholder="SS:DD"
            maxLength={5}
            value={f.endTime}
            onChange={field("endTime")}
          />
        ) : null}
      </View>
      <Choice
        label="Tekrar"
        value={f.frequency}
        options={[
          ["", "Yok"],
          ["DAILY", "Her gün"],
          ["WEEKLY", "Her hafta"],
        ]}
        onChange={(v) => c.edit({ frequency: v as Frequency | "" })}
      />
      {f.frequency === "WEEKLY" ? (
        <View style={ui.row}>
          {dayNames.map((n, i) => (
            <Button
              key={n}
              title={n}
              kind={f.daysOfWeek.includes(i + 1) ? "selected" : "plain"}
              onPress={() => c.toggleDay(i + 1)}
            />
          ))}
        </View>
      ) : null}
      {f.frequency ? (
        <Field
          label="Tekrarın son günü (isteğe bağlı)"
          placeholder="YYYY-AA-GG"
          maxLength={10}
          value={f.endDate}
          onChange={field("endDate")}
        />
      ) : null}
      {missions.length ? (
        <Choice
          label="Misyon"
          value={f.missionId}
          options={[["", "Seçilmedi"], ...missions]}
          onChange={field("missionId")}
        />
      ) : null}
      {c.accounts.length && !a?.calendarAccountId ? (
        <Choice
          label="Takvim"
          value={f.calendarAccountId}
          options={[
            ["", "Yalnızca SPTM"],
            ...c.accounts.map((x) => [x.id, x.accountName] as [string, string]),
          ]}
          onChange={field("calendarAccountId")}
        />
      ) : null}
      {a ? <SyncStatus appointment={a} /> : null}
      {c.error ? (
        <Text accessibilityRole="alert" style={ui.error}>
          {c.error}
        </Text>
      ) : null}
      <View style={ui.row}>
        <Button
          title="Kaydet"
          kind="primary"
          disabled={c.busy}
          onPress={c.save}
        />
        <Button title="Kapat" onPress={c.close} />
        {a && !c.deleting ? (
          <Button
            title="Sil"
            kind="danger"
            onPress={() => c.setDeleting(true)}
          />
        ) : null}
      </View>
      {a && c.deleting ? (
        <View style={ui.notice}>
          <Text style={ui.text}>
            {a.title} silinsin mi?
            {a.recurrence ? " Serideki bütün randevular silinir." : ""}
            {a.calendarName ? " Bağlı takvimden de silinir." : ""}
          </Text>
          <View style={ui.row}>
            <Button
              title="Evet, sil"
              kind="danger"
              disabled={c.busy}
              onPress={c.remove}
            />
            <Button title="Vazgeç" onPress={() => c.setDeleting(false)} />
          </View>
        </View>
      ) : null}
      {a ? (
        <>
          <Text style={ui.subtitle}>Notlar</Text>
          {a.notes.map((n) => (
            <View key={n.id} style={ui.entry}>
              <Text style={ui.text}>{n.text}</Text>
              <Text style={ui.muted}>{stamp(n.createdAt, c.zone)}</Text>
            </View>
          ))}
          <TextInput
            accessibilityLabel="Yeni not"
            placeholder="Görüşme notu…"
            placeholderTextColor="#789384"
            multiline
            maxLength={20000}
            style={[ui.input, ui.multiline]}
            value={c.note}
            onChangeText={c.setNote}
          />
          <Button
            title="Not ekle"
            disabled={c.busy || !c.note.trim()}
            onPress={c.addNote}
          />
          {c.integrations?.tasks && missions.length ? (
            <>
              {mainMission ? (
                <View>
                  <Text style={ui.subtitle}>Ana misyonum</Text>
                  <Text style={ui.text}>{mainMission}</Text>
                </View>
              ) : null}
              <Field
                label="Takip görevi"
                maxLength={200}
                value={c.followUp}
                onChange={c.setFollowUp}
              />
              <Choice
                label="Takip görevinin misyonu"
                value={target}
                options={missions}
                onChange={setMission}
              />
              <Button
                title="Takip görevi oluştur"
                disabled={c.busy || !c.followUp.trim()}
                onPress={() => c.addFollowUp(target)}
              />
            </>
          ) : null}
        </>
      ) : null}
    </Card>
  );
}

function Accounts({ c }: { c: CalendarState }) {
  return (
    <Card title="Bağlı takvimler">
      {c.accounts.map((a) => (
        <View key={a.id} style={ui.entry}>
          <Text style={ui.text}>{a.accountName}</Text>
          <Text style={ui.muted}>
            {a.needsReconnect
              ? "Erişim izni kaldırılmış. Takvimi yeniden bağla."
              : a.lastSyncedAt
                ? "Son eşitleme: " + stamp(a.lastSyncedAt, c.zone)
                : "Henüz eşitlenmedi."}
          </Text>
          {c.disconnecting?.id === a.id ? (
            <View style={ui.row}>
              <Button
                title="Bağlantıyı kaldır"
                kind="danger"
                disabled={c.busy}
                onPress={() => c.disconnect(a)}
              />
              <Button title="Vazgeç" onPress={() => c.setDisconnecting(null)} />
            </View>
          ) : (
            <Button title="Kaldır…" onPress={() => c.setDisconnecting(a)} />
          )}
        </View>
      ))}
      {c.integrations?.calendar && webClientId ? (
        <Button
          title="Google Takvim bağla"
          disabled={c.busy}
          onPress={() => c.connect("android", authorize)}
        />
      ) : (
        <Text style={ui.muted}>
          Google Takvim bağlantısı bu kurulumda henüz yapılandırılmadı.
        </Text>
      )}
    </Card>
  );
}
function NotificationCard({
  configured,
  ...props
}: ScreenProps & { configured: boolean }) {
  const n = useNotifications(props, configured ? androidPush : null);
  return (
    <Card title="Bildirimler">
      <Text style={ui.muted}>
        {!configured
          ? "Bildirim gönderimi bu kurulumda henüz yapılandırılmadı."
          : n.enabled
            ? "Randevu, görev ve plan hatırlatmaları bu cihaza gelir."
            : "Hatırlatmaları almak için bildirimleri aç."}
      </Text>
      {configured ? (
        <Button
          title={n.enabled ? "Bu cihazda kapat" : "Bu cihazda aç"}
          disabled={n.busy}
          onPress={() => (n.enabled ? n.disable() : n.enable())}
        />
      ) : null}
      {n.error ? (
        <Text accessibilityRole="alert" style={ui.error}>
          {n.error}
        </Text>
      ) : null}
    </Card>
  );
}
