import { useState } from "react";
import { Text, View } from "react-native";
import type { ScreenProps } from "../../../../packages/client-core";
import {
  arrange,
  confirmText,
  dueLabels,
  missionTitle,
  quadrantLabels,
  quadrantOf,
  quadrants,
  statuses,
  statusLabels,
  taskViewLabels,
  useTasks,
  type DueFilter,
  type TaskFilters,
  type TasksState,
  type TaskView,
} from "../../../../packages/client-core/tasks";
import {
  formatDay,
  formatDue,
} from "../../../../packages/client-core/planning";
import type { Task } from "../../../../packages/contracts";
import { Choice, Field, TaskDetails, TaskForm, Toggle } from "./TaskForm";
import { Button, Card, Feedback, ui } from "./ui";

function TaskRow({
  t,
  task,
  depth = 0,
}: {
  t: TasksState;
  task: Task;
  depth?: number;
}) {
  const done = task.status === "COMPLETED";
  const late =
    !done && !!task.dueDateTime && Date.parse(task.dueDateTime) < Date.now();
  const parent =
    !depth && t.open.find((x) => x.id === task.parentTaskId)?.title;
  const meta = [
    statusLabels[task.status] +
      (task.deferredUntil
        ? ": " + formatDay(task.deferredUntil, { dateStyle: "medium" })
        : ""),
    task.completedOn && formatDay(task.completedOn, { dateStyle: "medium" }),
    task.dueDateTime &&
      (late ? "Tarihi geçti: " : "Son tarih ") +
        formatDue(task.dueDateTime, t.zone),
    task.isNextAction && "Sıradaki eylem",
    parent && "Üst görev: " + parent,
    t.missionName(task.missionId),
    ...task.contextIds.map(t.contextName),
  ].filter(Boolean);
  const label = (action: string) => task.title + ": " + action;
  return (
    <View style={[ui.entry, { marginLeft: Math.min(depth, 3) * 14 }]}>
      <Text style={[ui.text, done && ui.done]}>
        <Text accessibilityLabel={quadrantLabels[quadrantOf(task)]}>
          Q{quadrantOf(task)} ·{" "}
        </Text>
        {task.title}
      </Text>
      <Text style={ui.muted}>{meta.join(" · ")}</Text>
      <View style={ui.row}>
        {!task.archived ? (
          <>
            {!done ? (
              <Button
                title="Tamamla"
                label={label("Tamamla")}
                disabled={t.busy}
                onPress={() => t.complete(task)}
              />
            ) : null}
            <Button
              title="Düzenle"
              label={label("Düzenle")}
              disabled={t.busy}
              onPress={() => t.select(task)}
            />
            <Button
              title="Alt görev"
              label={label("Alt görev ekle")}
              disabled={t.busy}
              onPress={() => t.startNew(task)}
            />
            <Button
              title="Arşivle"
              label={label("Arşivle")}
              disabled={t.busy}
              onPress={() => t.ask("archive", task)}
            />
          </>
        ) : null}
        <Button
          title="Sil"
          label={label("Sil")}
          disabled={t.busy}
          onPress={() => t.ask("delete", task)}
        />
      </View>
    </View>
  );
}

// TaskListView and QuadrantView on Android (FR-25–FR-30, FR-34, FR-35, FR-78, FR-79).
export function TasksScreen(props: ScreenProps) {
  const t = useTasks(props);
  const [filtering, setFiltering] = useState(false);
  const f = t.filters;
  const labelled = <K extends string>(labels: Record<K, string>) =>
    Object.entries(labels) as [string, string][];
  // The page does not scroll to a card, so a form or a question replaces the list.
  if (t.confirming)
    return (
      <View style={ui.notice} accessibilityRole="alert">
        <Text style={ui.text}>{confirmText(t.confirming)}</Text>
        <View style={ui.row}>
          <Button title="Vazgeç" onPress={t.dismiss} />
          <Button
            title={
              t.confirming.action === "archive" ? "Evet, arşivle" : "Evet, sil"
            }
            kind="danger"
            disabled={t.busy}
            onPress={t.confirm}
          />
        </View>
      </View>
    );
  if (t.form)
    return (
      <View style={ui.screen}>
        <TaskForm key={t.form.id} t={t} />
        {t.details ? <TaskDetails key={"d" + t.form.id} t={t} /> : null}
        {/* The form shows the error next to its buttons. */}
        <Feedback busy={t.busy} error="" status={t.status} />
      </View>
    );
  return (
    <View style={ui.screen}>
      <Card>
        <Choice
          label="Görünüm"
          value={t.view}
          options={labelled(taskViewLabels)}
          onChange={(v) => t.setView(v as TaskView)}
        />
        <View style={ui.row}>
          <Button
            title="Yeni görev"
            kind="primary"
            disabled={!t.missions?.length}
            onPress={() => t.startNew()}
          />
          <Button title="Yenile" disabled={t.busy} onPress={t.refresh} />
          <Button
            title={filtering ? "Filtreleri gizle" : "Filtrele"}
            onPress={() => setFiltering(!filtering)}
          />
          {t.filtered ? (
            <Button title="Filtreleri temizle" onPress={t.clearFilters} />
          ) : null}
        </View>
        {t.missions !== undefined && !t.missions?.length ? (
          <View style={ui.notice}>
            <Text style={ui.text}>
              Her görev bir misyona bağlıdır.{" "}
              {t.missions === null
                ? "Misyon bölümü açıldığında görev ekleyebilirsin."
                : "Görev eklemek için önce misyonunu yaz."}
            </Text>
            {t.missions ? (
              <Button
                title="Misyona git"
                onPress={() => props.navigate("mission")}
              />
            ) : null}
          </View>
        ) : null}
        {filtering ? (
          <>
            <Field
              label="Ara"
              maxLength={200}
              value={f.q}
              onChange={(q) => t.setFilter({ q })}
            />
            <Choice
              label="Misyon"
              value={f.missionId}
              options={[
                ["", "Tüm misyonlar"],
                ...(t.missions ?? []).map(
                  (m) =>
                    [m.id, missionTitle(m).slice(0, 40)] as [string, string],
                ),
              ]}
              onChange={(missionId) => t.setFilter({ missionId })}
            />
            <Choice
              label="Bağlam"
              value={f.contextId}
              options={[
                ["", "Tüm bağlamlar"],
                ...t.contexts.map((c) => [c.id, c.name] as [string, string]),
              ]}
              onChange={(contextId) => t.setFilter({ contextId })}
            />
            <Choice
              label="Son tarih"
              value={f.due}
              options={labelled(dueLabels)}
              onChange={(due) => t.setFilter({ due: due as DueFilter })}
            />
            <Choice
              label="Durum"
              value={f.status}
              options={[
                ["", "Açık görevler"],
                ...statuses.map(
                  (s) => [s, statusLabels[s]] as [string, string],
                ),
                ["ARCHIVED", "Arşiv"],
              ]}
              onChange={(s) =>
                t.setFilter({ status: s as TaskFilters["status"] })
              }
            />
            <Toggle
              title="Yalnızca sıradaki eylemler"
              on={f.next}
              onPress={() => t.setFilter({ next: !f.next })}
            />
          </>
        ) : null}
        <Feedback busy={t.busy} error={t.error} status={t.status} />
      </Card>
      {t.view === "list" ? (
        <Card title={`Görevler (${t.tasks.length})`}>
          {!t.tasks.length && !t.busy ? (
            <Text style={ui.muted}>
              {t.filtered ? "Bu filtreye uyan görev yok." : "Açık görev yok."}
            </Text>
          ) : null}
          {arrange(t.tasks).map(({ task, depth }) => (
            <TaskRow key={task.id} t={t} task={task} depth={depth} />
          ))}
        </Card>
      ) : (
        quadrants.map((q) => {
          const group = t.tasks.filter((x) => quadrantOf(x) === q);
          return (
            <Card key={q} title={quadrantLabels[q]}>
              {group.length ? (
                group.map((task) => <TaskRow key={task.id} t={t} task={task} />)
              ) : (
                <Text style={ui.muted}>Görev yok.</Text>
              )}
            </Card>
          );
        })
      )}
    </View>
  );
}
