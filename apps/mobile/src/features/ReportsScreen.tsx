import { Text, View } from "react-native";
import type { ScreenProps } from "../../../../packages/client-core";
import {
  duration,
  periodLabels,
  useReport,
  type Period,
} from "../../../../packages/client-core/reports";
import { Button, Card, Feedback, ui } from "./ui";

function Bar({
  label,
  value,
  share,
}: {
  label: string;
  value: string;
  share: number;
}) {
  return (
    <View
      accessible
      accessibilityLabel={label + ": " + value}
      style={{ gap: 4 }}
    >
      <View style={ui.between}>
        <Text style={[ui.text, { flexShrink: 1 }]}>{label}</Text>
        <Text style={ui.text}>{value}</Text>
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: "#e3e9e1" }}>
        <View
          style={{
            height: 8,
            borderRadius: 4,
            backgroundColor: "#2a6b52",
            width: `${Math.round(share * 100)}%`,
          }}
        />
      </View>
    </View>
  );
}
// ReportsView on Android (FR-74).
export function ReportsScreen(props: ScreenProps) {
  const r = useReport(props);
  const m = r.report?.metrics;
  const total = Math.max(1, m?.trackedMinutes ?? 0);
  return (
    <View style={ui.screen}>
      <Card>
        <View style={ui.between}>
          <Button title="‹" label="Önceki dönem" onPress={() => r.shift(-1)} />
          <Text
            style={[
              ui.text,
              { fontWeight: "700", flex: 1, textAlign: "center" },
            ]}
          >
            {r.heading}
          </Text>
          <Button
            title="›"
            label="Sonraki dönem"
            disabled={!r.canGoForward}
            onPress={() => r.shift(1)}
          />
        </View>
        <View style={ui.row}>
          {(Object.keys(periodLabels) as Period[]).map((p) => (
            <Button
              key={p}
              title={periodLabels[p]}
              kind={p === r.period ? "selected" : "plain"}
              onPress={() => r.setPeriod(p)}
            />
          ))}
        </View>
        <Feedback busy={r.busy} error={r.error} status={r.status} />
        <Text style={ui.text}>Tamamlanan görev: {m?.completed ?? "–"}</Text>
        <Text style={ui.text}>
          Günlük listelere giren görev: {m?.planned ?? "–"}
        </Text>
        <Text style={ui.text}>
          Kayıtlı süre: {m ? duration(m.trackedMinutes) : "–"}
        </Text>
      </Card>
      {r.report ? (
        <>
          <Card title="Tamamlanan görevler">
            {!m?.completed ? (
              <Text style={ui.muted}>Bu dönemde tamamlanan görev yok.</Text>
            ) : null}
            {r.bars
              .filter((b) => b.count)
              .map((b) => (
                <Bar
                  key={b.key}
                  label={b.label + (r.period === "quarter" ? " haftası" : "")}
                  value={String(b.count)}
                  share={b.count / r.peak}
                />
              ))}
          </Card>
          <Card title="Misyonlara göre süre">
            {!r.report.timeByMission.length ? (
              <Text style={ui.muted}>Bu dönemde kayıtlı süre yok.</Text>
            ) : null}
            {r.report.timeByMission.map((t) => (
              <Bar
                key={t.missionId}
                label={t.title}
                value={duration(t.minutes)}
                share={t.minutes / total}
              />
            ))}
          </Card>
          <Card title="Hedef ilerlemesi">
            <Text style={ui.muted}>
              Hedefe bağlı görevlerin bugünkü durumu.
            </Text>
            {!r.report.goals.length ? (
              <Text style={ui.muted}>Hedef yok.</Text>
            ) : null}
            {r.report.goals.map((g) => (
              <Bar
                key={g.goalId}
                label={g.title}
                value={"%" + g.progress}
                share={g.progress / 100}
              />
            ))}
          </Card>
        </>
      ) : null}
    </View>
  );
}
