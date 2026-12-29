import type { Session, LoginResponse, Settings, SettingsView } from "./index";
export type TaskStatus =
  "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED" | "DEFERRED";
export type PriorityClass = "A" | "B" | "C";
export type HabitType = "BUILD" | "QUIT";
export type Frequency = "DAILY" | "WEEKLY";
export type ProviderType = "GOOGLE" | "OUTLOOK" | "LOCAL_DEVICE";
export type SyncOperation = "NONE" | "PUSH" | "DELETE";
export type SyncStatus = "SYNCED" | "FAILED";
export type ReminderPurpose =
  "TASK" | "APPOINTMENT" | "HABIT" | "MORNING_PLAN" | "WEEKLY_REVIEW";
export type ChannelType = "FCM" | "WEB_PUSH";

export type Id = string;
export type Day = string;
export type Instant = string;
export type Version = { updatedAt: Instant };
type Row = Version & { id: Id };
type Edit = { updatedAt: Instant | null };
type Named = { name: string; description: string };
export type TextEdit = Edit & { text: string };
export type NewText = { id: Id; text: string };
export type Confirm = Version & { confirmed: true };
export type Completion = Version & { date: Day };
export type Vision = Row & { text: string; values: Value[] };
export type ValueData = Edit & Named & { visionId: Id };
export type Value = Row & ValueData;
export type MissionAnswers = { answers: string[] };
export type MissionData = TextEdit & { parentMissionId: Id };
export type Mission = Row & {
  parentMissionId: Id | null;
  text: string;
  status: string;
  isMain: boolean;
};
export type MissionVersion = Row & { text: string; savedOn: Instant };
export type RoleData = Edit & Named;
export type Role = Row & Named;
export type GoalData = {
  id: Id;
  missionId: Id;
  roleId?: Id;
  parentGoalId?: Id;
  title: string;
  description: string;
  targetDate: Day;
};
export type Goal = Row &
  GoalData & {
    status: string;
    completedOn: Day | null;
    archivedOn: Day | null;
  };
export type InboxItem = Row & NewText & { capturedAt: Instant };
export type TaskData = {
  id: Id;
  missionId: Id;
  goalId?: Id | null;
  parentTaskId?: Id | null;
  appointmentId?: Id | null;
  title: string;
  description?: string;
  dueDateTime?: Instant | null;
  location?: string;
  importance?: boolean;
  urgency?: boolean;
  estimatedEffortMin?: number;
  status?: TaskStatus;
  isNextAction?: boolean;
  deferredUntil?: Day | null;
  contextIds?: Id[];
};
export type Task = Row &
  Required<TaskData> & { archived: boolean; completedOn: Day | null };
export type ProcessItem = Version & { task: TaskData };
export type TaskEdit = Version & Omit<TaskData, "id">;
// Without `status`, `parentTaskId` or `archived: true` the result is the Master Task List
// (FR-28): neither completed nor archived. Due days are inclusive, in the owner's time zone.
export type TaskFilter = {
  status?: TaskStatus;
  missionId?: Id;
  goalId?: Id;
  parentTaskId?: Id;
  contextId?: Id;
  isNextAction?: boolean;
  dueFrom?: Day;
  dueTo?: Day;
  archived?: boolean;
  q?: string;
};
export type ContextData = { id: Id; name: string };
export type Context = Row & ContextData;
export type ChecklistData = Edit & {
  text: string;
  done: boolean;
  position: number;
};
export type ChecklistItem = Row & ChecklistData & { taskId: Id };
export type Note = Row & { text: string; createdAt: Instant };
export type TimeData = { id: Id; date: Day; durationMin: number };
export type TimeEntry = Row & TimeData & { taskId: Id };
export type TaskRef = { taskId: Id };
export type Priority = Version & { priorityClass: PriorityClass; rank: number };
// Current task attributes shown on a daily list; archived tasks stay visible on past days.
export type TaskBrief = Version & {
  title: string;
  status: TaskStatus;
  archived: boolean;
  completedOn: Day | null;
  dueDateTime: Instant | null;
  missionId: Id;
};
export type DailyEntry = Row &
  TaskRef & {
    priorityClass: PriorityClass | null;
    rank: number | null;
    carriedOver: boolean;
    task: TaskBrief;
  };
export type DailyPlan = Row & {
  date: Day;
  entries: DailyEntry[];
  note: Note | null;
  appointments: Appointment[];
};
export type Range = { from: Day; to: Day };
export type EventData = {
  title: string;
  start: Instant;
  end: Instant;
  location: string;
  // Days are 1 (Monday) to 7 (Sunday), as in Settings.weeklyReviewDay.
  recurrence?: {
    frequency: Frequency;
    daysOfWeek: number[];
    endDate?: Day;
  } | null;
};
export type AppointmentData = EventData & {
  id: Id;
  missionId?: Id | null;
  calendarAccountId?: Id | null;
};
export type AppointmentEdit = Version & Omit<AppointmentData, "id">;
// Reading a range expands recurring appointments (FR-48): `start`/`end` belong to the shown
// occurrence, `seriesStart`/`seriesEnd` are the stored times that an edit sends back.
export type Appointment = Row &
  AppointmentData & {
    seriesStart: Instant;
    seriesEnd: Instant;
    notes: Note[];
    calendarName: string | null;
    syncState: AppointmentSync;
  };
// NONE: not linked to an external calendar. PENDING/FAILED: "will sync later" (FR-58).
export type AppointmentSync = "NONE" | "SYNCED" | "PENDING" | "FAILED";
export type Connect = {
  provider: ProviderType;
  authCode: string;
  client: "web" | "android";
};
export type CalendarAccount = Row & {
  provider: ProviderType;
  accountName: string;
  lastSyncedAt: Instant | null;
  // The owner revoked the permission; polling stops until the calendar is connected again.
  needsReconnect: boolean;
};
// Tells the owner which version of a conflicting change was replaced (FR-57). UNRESOLVED
// waits for a choice because the calendar gave no comparable deletion time.
export type SyncOutcome = "LOCAL_KEPT" | "REMOTE_KEPT" | "UNRESOLVED";
export type SyncNotice = Row & {
  title: string;
  outcome: SyncOutcome;
  // Null when the replaced change was a deletion.
  replaced: Pick<EventData, "title" | "start" | "end" | "location"> | null;
  createdAt: Instant;
};
export type SyncChoice = { choice: "LOCAL" | "REMOTE" };
// Optional external services that this installation has credentials for.
export type Integrations = { calendar: boolean; notifications: boolean };
export type HabitData = Edit & {
  name: string;
  type: HabitType;
  targetDaysPerWeek: number;
  startDate: Day;
  reminderTime?: string | null;
};
export type Habit = Row & HabitData;
export type HabitCheck = Edit & { done: boolean };
export type HabitGrid = {
  habits: Habit[];
  checks: (HabitCheck & { habitId: Id; date: Day })[];
};
export type WeekSummary = {
  weekStart: Day;
  completed: number;
  remaining: number;
  carriedOver: number;
  timeByMission: { missionId: Id; title: string; minutes: number }[];
  habits: HabitGrid;
};
export type RetroData = Edit & {
  wentWell: string;
  wentBadly: string;
  proudOf: string;
};
export type WeeklyReview = Version & RetroData & { weekStart: Day };
export type KeyTask = TaskRef & { roleId: Id; plannedDate?: Day };
export type PlanData = Edit & { keyTasks: KeyTask[] };
export type KeyTaskView = KeyTask & {
  title: string;
  status: TaskStatus;
  roleName: string;
};
export type WeeklyPlan = Row & { weekStart: Day; keyTasks: KeyTaskView[] };
export type DeviceData = { token: string; channel: ChannelType };
// metrics: planned (tasks on the daily lists), completed, trackedMinutes.
export type Report = Range & {
  metrics: Record<string, number>;
  completedByDay: { date: Day; count: number }[];
  // Current share of completed tasks, 0 to 100.
  goals: { goalId: Id; title: string; progress: number }[];
  timeByMission: { missionId: Id; title: string; minutes: number }[];
};
export type Suggestion = { taskId: Id; reason: string };
export type Login = { googleIdToken: string; client: "web" | "android" };
export type ExportFile = {
  formatVersion: 1;
  exportedAt: Instant;
  records: Record<string, unknown[]>;
};

export const routes = {
  getVision: { method: "GET", path: "/vision" },
  saveVision: { method: "PUT", path: "/vision" },
  saveValue: { method: "PUT", path: "/values/:id" },
  deleteValue: { method: "DELETE", path: "/values/:id" },
  draftMission: { method: "POST", path: "/missions/draft" },
  saveMission: { method: "PUT", path: "/missions/main" },
  getMissionTree: { method: "GET", path: "/missions" },
  getRoles: { method: "GET", path: "/roles" },
  getGoals: { method: "GET", path: "/missions/:id/goals" },
  getMissionHistory: { method: "GET", path: "/missions/:id/history" },
  saveSubMission: { method: "PUT", path: "/missions/:id" },
  deleteSubMission: { method: "DELETE", path: "/missions/:id" },
  saveRole: { method: "PUT", path: "/roles/:id" },
  deleteRole: { method: "DELETE", path: "/roles/:id" },
  createGoal: { method: "POST", path: "/goals" },
  getGoalProgress: { method: "GET", path: "/goals/:id/progress" },
  getMissionProgress: { method: "GET", path: "/missions/:id/progress" },
  completeGoal: { method: "POST", path: "/goals/:id/complete" },
  reopenGoal: { method: "POST", path: "/goals/:id/reopen" },
  archiveGoal: { method: "POST", path: "/goals/:id/archive" },
  getAchievements: { method: "GET", path: "/achievements" },
  capture: { method: "POST", path: "/inbox" },
  getInbox: { method: "GET", path: "/inbox" },
  processItem: { method: "POST", path: "/inbox/:id/process" },
  discardInboxItem: { method: "DELETE", path: "/inbox/:id" },
  createTask: { method: "POST", path: "/tasks" },
  updateTask: { method: "PUT", path: "/tasks/:id" },
  completeTask: { method: "POST", path: "/tasks/:id/complete" },
  findTasks: { method: "GET", path: "/tasks" },
  getContexts: { method: "GET", path: "/contexts" },
  createContext: { method: "POST", path: "/contexts" },
  getChecklist: { method: "GET", path: "/tasks/:id/checklist" },
  saveChecklistItem: { method: "PUT", path: "/tasks/:id/checklist/:itemId" },
  deleteChecklistItem: {
    method: "DELETE",
    path: "/tasks/:id/checklist/:itemId",
  },
  addTaskNote: { method: "POST", path: "/tasks/:id/notes" },
  getTaskNotes: { method: "GET", path: "/tasks/:id/notes" },
  getTimeEntries: { method: "GET", path: "/tasks/:id/time" },
  recordTime: { method: "POST", path: "/tasks/:id/time" },
  archiveTask: { method: "POST", path: "/tasks/:id/archive" },
  deleteTask: { method: "DELETE", path: "/tasks/:id" },
  getDailyPlan: { method: "GET", path: "/days/:date" },
  addTask: { method: "POST", path: "/days/:date/tasks" },
  prioritize: { method: "PUT", path: "/entries/:id/priority" },
  saveDailyNote: { method: "PUT", path: "/days/:date/note" },
  hasUnfinishedA: { method: "GET", path: "/days/:date/unfinished-a" },
  createAppointment: { method: "POST", path: "/appointments" },
  updateAppointment: { method: "PUT", path: "/appointments/:id" },
  deleteAppointment: { method: "DELETE", path: "/appointments/:id" },
  getAppointments: { method: "GET", path: "/appointments" },
  addAppointmentNote: { method: "POST", path: "/appointments/:id/notes" },
  connectAccount: { method: "POST", path: "/calendars" },
  disconnectAccount: { method: "DELETE", path: "/calendars/:id" },
  pollChanges: { method: "POST", path: "/calendars/refresh" },
  getAccounts: { method: "GET", path: "/calendars" },
  getSyncNotices: { method: "GET", path: "/calendars/notices" },
  resolveSyncNotice: { method: "POST", path: "/calendars/notices/:id" },
  dismissSyncNotice: { method: "DELETE", path: "/calendars/notices/:id" },
  getIntegrations: { method: "GET", path: "/integrations" },
  saveHabit: { method: "PUT", path: "/habits/:id" },
  deleteHabit: { method: "DELETE", path: "/habits/:id" },
  toggleCheck: { method: "PUT", path: "/habits/:id/checks/:date" },
  getMonth: { method: "GET", path: "/habits/month/:month" },
  getWeekSummary: { method: "GET", path: "/weeks/:week/summary" },
  saveRetrospective: { method: "PUT", path: "/weeks/:week/review" },
  saveWeeklyPlan: { method: "PUT", path: "/weeks/:week" },
  getWeeklyPlan: { method: "GET", path: "/weeks/:week" },
  getRetrospective: { method: "GET", path: "/weeks/:week/review" },
  registerDevice: { method: "POST", path: "/devices" },
  unregisterDevice: { method: "DELETE", path: "/devices" },
  getReport: { method: "GET", path: "/reports" },
  suggestPriorities: { method: "GET", path: "/days/:date/suggestions" },
  suggestNextWeek: { method: "GET", path: "/weeks/:week/suggestions" },
  signIn: { method: "POST", path: "/auth/google" },
  session: { method: "GET", path: "/session" },
  signOut: { method: "POST", path: "/auth/logout" },
  getSettings: { method: "GET", path: "/settings" },
  saveSettings: { method: "PUT", path: "/settings" },
  exportData: { method: "GET", path: "/account/export" },
  deleteAllData: { method: "DELETE", path: "/account" },
} as const;
export interface Operations {
  getVision: { params: undefined; input: undefined; output: Vision };
  saveVision: { params: undefined; input: TextEdit; output: Vision };
  saveValue: { params: { id: string }; input: ValueData; output: Value };
  deleteValue: { params: { id: string }; input: Version; output: void };
  draftMission: { params: undefined; input: MissionAnswers; output: string };
  saveMission: { params: undefined; input: TextEdit; output: Mission };
  getMissionTree: { params: undefined; input: undefined; output: Mission[] };
  getRoles: { params: undefined; input: undefined; output: Role[] };
  getGoals: { params: { id: string }; input: undefined; output: Goal[] };
  getMissionHistory: {
    params: { id: string };
    input: undefined;
    output: MissionVersion[];
  };
  saveSubMission: {
    params: { id: string };
    input: MissionData;
    output: Mission;
  };
  deleteSubMission: { params: { id: string }; input: Version; output: void };
  saveRole: { params: { id: string }; input: RoleData; output: Role };
  deleteRole: { params: { id: string }; input: Version; output: void };
  createGoal: { params: undefined; input: GoalData; output: Goal };
  getGoalProgress: { params: { id: string }; input: undefined; output: number };
  getMissionProgress: {
    params: { id: string };
    input: undefined;
    output: number;
  };
  completeGoal: { params: { id: string }; input: Completion; output: Goal };
  reopenGoal: { params: { id: string }; input: Version; output: Goal };
  archiveGoal: { params: { id: string }; input: Confirm; output: Goal };
  getAchievements: { params: undefined; input: undefined; output: Goal[] };
  capture: { params: undefined; input: NewText; output: InboxItem };
  getInbox: { params: undefined; input: undefined; output: InboxItem[] };
  processItem: { params: { id: string }; input: ProcessItem; output: Task };
  discardInboxItem: { params: { id: string }; input: Confirm; output: void };
  createTask: { params: undefined; input: TaskData; output: Task };
  updateTask: { params: { id: string }; input: TaskEdit; output: Task };
  completeTask: { params: { id: string }; input: Completion; output: Task };
  findTasks: { params: undefined; input: TaskFilter; output: Task[] };
  getContexts: { params: undefined; input: undefined; output: Context[] };
  createContext: { params: undefined; input: ContextData; output: Context };
  getChecklist: {
    params: { id: string };
    input: undefined;
    output: ChecklistItem[];
  };
  deleteChecklistItem: {
    params: { id: string; itemId: string };
    input: Version;
    output: void;
  };
  saveChecklistItem: {
    params: { id: string; itemId: string };
    input: ChecklistData;
    output: ChecklistItem;
  };
  addTaskNote: { params: { id: string }; input: NewText; output: Note };
  getTaskNotes: { params: { id: string }; input: undefined; output: Note[] };
  getTimeEntries: {
    params: { id: string };
    input: undefined;
    output: TimeEntry[];
  };
  recordTime: { params: { id: string }; input: TimeData; output: TimeEntry };
  archiveTask: { params: { id: string }; input: Confirm; output: Task };
  deleteTask: { params: { id: string }; input: Confirm; output: void };
  getDailyPlan: {
    params: { date: string };
    input: undefined;
    output: DailyPlan;
  };
  addTask: { params: { date: string }; input: TaskRef; output: DailyEntry };
  prioritize: { params: { id: string }; input: Priority; output: DailyEntry };
  saveDailyNote: { params: { date: string }; input: TextEdit; output: Note };
  hasUnfinishedA: {
    params: { date: string };
    input: undefined;
    output: boolean;
  };
  createAppointment: {
    params: undefined;
    input: AppointmentData;
    output: Appointment;
  };
  updateAppointment: {
    params: { id: string };
    input: AppointmentEdit;
    output: Appointment;
  };
  deleteAppointment: { params: { id: string }; input: Version; output: void };
  getAppointments: { params: undefined; input: Range; output: Appointment[] };
  addAppointmentNote: { params: { id: string }; input: NewText; output: Note };
  connectAccount: {
    params: undefined;
    input: Connect;
    output: CalendarAccount;
  };
  disconnectAccount: { params: { id: string }; input: Version; output: void };
  pollChanges: { params: undefined; input: undefined; output: void };
  getAccounts: {
    params: undefined;
    input: undefined;
    output: CalendarAccount[];
  };
  getSyncNotices: {
    params: undefined;
    input: undefined;
    output: SyncNotice[];
  };
  resolveSyncNotice: {
    params: { id: string };
    input: SyncChoice;
    output: void;
  };
  dismissSyncNotice: {
    params: { id: string };
    input: undefined;
    output: void;
  };
  getIntegrations: {
    params: undefined;
    input: undefined;
    output: Integrations;
  };
  saveHabit: { params: { id: string }; input: HabitData; output: Habit };
  deleteHabit: { params: { id: string }; input: Version; output: void };
  toggleCheck: {
    params: { id: string; date: string };
    input: HabitCheck;
    output: HabitCheck;
  };
  getMonth: { params: { month: string }; input: undefined; output: HabitGrid };
  getWeekSummary: {
    params: { week: string };
    input: undefined;
    output: WeekSummary;
  };
  saveRetrospective: {
    params: { week: string };
    input: RetroData;
    output: WeeklyReview;
  };
  saveWeeklyPlan: {
    params: { week: string };
    input: PlanData;
    output: WeeklyPlan;
  };
  getWeeklyPlan: {
    params: { week: string };
    input: undefined;
    output: WeeklyPlan;
  };
  getRetrospective: {
    params: { week: string };
    input: undefined;
    output: WeeklyReview;
  };
  registerDevice: { params: undefined; input: DeviceData; output: void };
  unregisterDevice: {
    params: undefined;
    input: Pick<DeviceData, "token">;
    output: void;
  };
  getReport: { params: undefined; input: Range; output: Report };
  suggestPriorities: {
    params: { date: string };
    input: undefined;
    output: Suggestion[];
  };
  suggestNextWeek: {
    params: { week: string };
    input: undefined;
    output: Suggestion[];
  };
  signIn: { params: undefined; input: Login; output: LoginResponse };
  session: { params: undefined; input: undefined; output: Session };
  signOut: { params: undefined; input: undefined; output: void };
  getSettings: { params: undefined; input: undefined; output: SettingsView };
  saveSettings: { params: undefined; input: Settings; output: SettingsView };
  exportData: { params: undefined; input: undefined; output: ExportFile };
  deleteAllData: { params: undefined; input: Confirm; output: void };
}
export type Facade<K extends keyof Operations> = {
  [P in K]: (
    params: Operations[P]["params"],
    input: Operations[P]["input"],
  ) => Promise<Operations[P]["output"]>;
};
export type ChangeKind = "CREATE" | "UPDATE" | "DELETE";
// One remote state. DELETE is a deleted event; `absent` marks one the provider no longer
// knows. `modifiedAt` is null when the provider gives no comparable time.
export type ExternalChange = {
  eventId: string;
  revision: string;
  kind: "UPDATE" | "DELETE";
  absent?: boolean;
  // Set for one occurrence of a recurring event.
  seriesId?: string;
  data?: EventData;
  modifiedAt: Instant | null;
};
export type ExternalChanges = {
  changes: ExternalChange[];
  syncToken: string;
  // Set for a complete read: known events in this window that are missing were deleted.
  window?: { from: Instant; to: Instant };
};
// Server-only account with its decrypted credential; never sent to a client.
export type ProviderAccount = {
  id: Id;
  refreshToken: string;
  syncToken: string | null;
  timeZone: string;
};
export type ReminderTarget = { purpose: ReminderPurpose; id?: Id };
export interface TaskListener {
  taskChanged(task: Task): Promise<void>;
}
export interface AppointmentListener {
  appointmentChanged(a: Appointment, kind: ChangeKind): Promise<void>;
}
export interface CalendarProvider {
  connect(
    authCode: string,
    client: Connect["client"],
  ): Promise<{ refreshToken: string; accountName: string }>;
  revoke(refreshToken: string): Promise<void>;
  listChanges(acc: ProviderAccount, now: Instant): Promise<ExternalChanges>;
  readEvent(acc: ProviderAccount, eventId: string): Promise<ExternalChange>;
  // An existing ID returns the stored event instead of creating a duplicate.
  createEvent(
    acc: ProviderAccount,
    eventId: string,
    data: EventData,
  ): Promise<ExternalChange>;
  updateEvent(
    acc: ProviderAccount,
    eventId: string,
    data: EventData,
    revision: string,
  ): Promise<ExternalChange>;
  deleteEvent(
    acc: ProviderAccount,
    eventId: string,
    revision: string,
  ): Promise<void>;
}
// Title and time only, never notes or mission texts (SDD 3.5).
export type NotificationMessage = { title: string; body: string };
export interface NotificationChannel {
  send(device: DeviceData, message: NotificationMessage): Promise<void>;
}
export interface InternalServices {
  rollover(today: Day): Promise<void>;
  applyExternalChange(change: ExternalChange): Promise<void>;
  scheduleReminder(target: ReminderTarget, at: Instant): Promise<void>;
  dispatchDue(now: Instant): Promise<void>;
}
