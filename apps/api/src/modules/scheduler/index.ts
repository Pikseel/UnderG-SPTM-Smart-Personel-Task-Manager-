import type { ClockGateway } from "../../../../../packages/contracts";
import { localDate } from "../../../../../packages/contracts";
export type Owner = { id: string; timeZone: string };
export type Jobs = {
  rollover?: (owner: Owner, today: string) => Promise<void>;
  dispatchDue?: (owner: Owner, now: Date) => Promise<void>;
  pollChanges?: (owner: Owner) => Promise<void>;
};
export class SchedulerService {
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;
  private polling?: Promise<void>;
  private nextPoll?: Owner;
  private lastPoll?: number;
  constructor(
    private clock: ClockGateway,
    private owner: () => Promise<Owner | null>,
    private jobs: Jobs,
    private onError: (job: string) => void = (job) =>
      console.error("Scheduler failure", job),
  ) {}
  start() {
    if (this.timer) return this.running;
    this.timer = setInterval(() => {
      void this.tick();
    }, 60000);
    return this.tick();
  }
  async stop() {
    clearInterval(this.timer);
    this.timer = undefined;
    // An in-flight tick may start polling after stop() is called.
    await Promise.allSettled([this.running]);
    while (this.polling) await Promise.allSettled([this.polling]);
    this.lastPoll = undefined;
  }
  // A running pass may already have read its queue. Coalesce writes during
  // that pass into one more pass after it finishes, even if it fails.
  afterCalendarWrite(owner: Owner) {
    if (!this.jobs.pollChanges) return;
    if (this.polling) {
      this.nextPoll = owner;
      return;
    }
    void this.poll(owner).catch(() => this.onError("poll"));
  }
  poll(owner: Owner) {
    if (!this.jobs.pollChanges) throw new Error("Calendar not registered");
    return (this.polling ??= Promise.resolve()
      .then(() => this.jobs.pollChanges!(owner))
      .finally(() => {
        this.polling = undefined;
        const next = this.nextPoll;
        this.nextPoll = undefined;
        if (next) this.afterCalendarWrite(next);
      }));
  }
  tick(now = this.clock.now()) {
    return (this.running ??= this.run(now)
      .catch(() => this.onError("owner"))
      .finally(() => {
        this.running = undefined;
      }));
  }
  private async run(now: Date) {
    const owner = await this.owner();
    if (!owner) return;
    try {
      await this.jobs.rollover?.(owner, localDate(now, owner.timeZone));
    } catch {
      this.onError("rollover");
    }
    if (
      this.jobs.pollChanges &&
      (this.lastPoll === undefined || now.getTime() - this.lastPoll >= 300000)
    ) {
      this.lastPoll = now.getTime();
      void this.poll(owner).catch(() => this.onError("poll"));
    }
    try {
      await this.jobs.dispatchDue?.(owner, now);
    } catch {
      this.onError("dispatch");
    }
  }
}
