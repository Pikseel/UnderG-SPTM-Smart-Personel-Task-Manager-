import "dotenv/config";
import { loadCipher } from "./core/encryption";
import { PrismaClient } from "@prisma/client";
import { clock } from "../../../packages/contracts";
import { createApp, type Register } from "./app";
import { googleVerifier } from "./modules/account/auth";
import { SchedulerService, type Jobs } from "./modules/scheduler";
import { planningRoutes, rollover } from "./modules/planning";
import { habitRoutes } from "./modules/habit";
import { achievementRoutes } from "./modules/mission/achievements";
import { inboxRoutes } from "./modules/inbox";
import { taskEntryRoutes, taskService } from "./modules/task/create";
import { missionRoutes } from "./modules/mission";
import { reviewRoutes } from "./modules/review";
import {
  appointmentRoutes,
  appointmentService,
  appointmentsOn,
} from "./modules/appointment";
import {
  calendarListener,
  calendarRoutes,
  calendarSync,
  googleCalendar,
} from "./modules/calendar";
import { insightRoutes } from "./modules/insight";
import {
  loadChannels,
  notificationRoutes,
  notificationService,
  reminderControl,
} from "./modules/notification";
const db = new PrismaClient();
const env = process.env;
const cipher = loadCipher();
const origin = env.WEB_ORIGIN || "http://localhost:5173";
const channels = loadChannels(env.FCM_SERVICE_ACCOUNT, origin);
const reminders = reminderControl({ clock });
const notifications = notificationService({ db, clock, reminders, channels });
const appointments = appointmentService({
  clock,
  cipher,
  listeners: [reminders.appointmentListener, calendarListener(clock)],
});
const provider =
  env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? googleCalendar({
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
      })
    : undefined;
const sync = calendarSync({ db, clock, cipher, appointments, provider });
const jobs: Jobs = {
  rollover: (owner, today) => rollover(db, owner, today),
  dispatchDue: notifications.dispatchDue,
  pollChanges: sync.pollChanges,
};
const scheduler = new SchedulerService(
  clock,
  () =>
    db.user.findUnique({
      where: { singleton: true },
      select: { id: true, timeZone: true },
    }),
  jobs,
);
const tasks = taskService(reminders.taskListener);
const modules: Register[] = [
  taskEntryRoutes(tasks),
  inboxRoutes({ clock, cipher, appointments, tasks }),
  achievementRoutes(clock),
  missionRoutes({ clock, cipher }),
  planningRoutes({
    clock,
    cipher,
    appointmentsOn: appointmentsOn(appointments),
  }),
  appointmentRoutes(appointments, (owner) =>
    scheduler.afterCalendarWrite(owner),
  ),
  notificationRoutes({ clock }),
  insightRoutes({ clock, cipher }),
  calendarRoutes({
    db,
    cipher,
    sync,
    provider,
    poll: (owner) => scheduler.poll(owner),
    notifications: !!env.FCM_SERVICE_ACCOUNT,
    tasks: true,
  }),
  habitRoutes({ clock }),
  reviewRoutes({ clock, cipher }),
];
const app = createApp(
  db,
  {
    secret: env.SESSION_SECRET || "",
    cipher,
    origin,
    timeZone: env.OWNER_TIMEZONE || "Europe/Istanbul",
    ownerEmail: env.OWNER_EMAIL,
    verify: googleVerifier(env.GOOGLE_CLIENT_ID),
    clock,
    reschedule: reminders.reschedule,
    // Habit reminders need a delivery channel, so they are offered only with FCM.
    supportedFeatures: [
      "prioritySuggestions",
      "weeklySuggestions",
      ...(env.FCM_SERVICE_ACCOUNT ? (["habitReminders"] as const) : []),
    ],
  },
  modules,
);
async function start() {
  await db.$connect();
  await scheduler.start();
  const server = app.listen(Number(env.PORT || 3000), "0.0.0.0", () =>
    console.log("SPTM API ready"),
  );
  const close = () =>
    server.close(async () => {
      await scheduler.stop();
      await db.$disconnect();
    });
  process.once("SIGINT", close);
  process.once("SIGTERM", close);
}
start().catch(async () => {
  console.error(
    "API başlatılamadı. Veritabanı ve yapılandırmayı kontrol edin.",
  );
  await db.$disconnect();
  process.exitCode = 1;
});
