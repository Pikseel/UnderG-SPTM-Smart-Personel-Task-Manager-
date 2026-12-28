import "dotenv/config";
import { loadCipher } from "./core/encryption";
import { PrismaClient } from "@prisma/client";
import { clock } from "../../../packages/contracts";
import { createApp, type Register } from "./app";
import { googleVerifier } from "./modules/account/auth";
import { SchedulerService, type Jobs } from "./modules/scheduler";
import { planningRoutes, rollover } from "./modules/planning";
import { habitRoutes } from "./modules/habit";
import { reviewRoutes } from "./modules/review";
import {
  appointmentRoutes,
  appointmentService,
  appointmentsOn,
} from "./modules/appointment";
const db = new PrismaClient();
const env = process.env;
const cipher = loadCipher();
const appointments = appointmentService({ clock, cipher });
const jobs: Jobs = {
  rollover: (owner, today) => rollover(db, owner, today),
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
const modules: Register[] = [
  planningRoutes({
    clock,
    cipher,
    appointmentsOn: appointmentsOn(appointments),
  }),
  appointmentRoutes(appointments),
  habitRoutes({ clock }),
  reviewRoutes({ clock, cipher }),
];
const app = createApp(
  db,
  {
    secret: env.SESSION_SECRET || "",
    cipher,
    origin: env.WEB_ORIGIN || "http://localhost:5173",
    timeZone: env.OWNER_TIMEZONE || "Europe/Istanbul",
    ownerEmail: env.OWNER_EMAIL,
    verify: googleVerifier(env.GOOGLE_CLIENT_ID),
    clock,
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
