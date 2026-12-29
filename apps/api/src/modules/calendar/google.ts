import { OAuth2Client } from "google-auth-library";
import {
  instantOf,
  wallClock,
  type CalendarProvider,
  type Connect,
  type EventData,
  type ExternalChange,
  type ExternalChanges,
  type ProviderAccount,
} from "../../../../../packages/contracts";
import { revokeGoogle } from "../account/data";
import { fromRrule, toRrule } from "./rrule";

// The remote event changed after it was read (HTTP 412).
export class PreconditionFailed extends Error {}
// The owner withdrew the permission: the calendar must be connected again.
export class AccessRevoked extends Error {}
export class ConnectRejected extends Error {}

// Events only (NFR-L3); identity comes from the separate sign-in.
export const calendarScope = "https://www.googleapis.com/auth/calendar.events";
const base = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const day = 86_400_000;
const past = 30 * day;
const future = 365 * day;

type GoogleTime = { date?: string; dateTime?: string };
export type GoogleEvent = {
  id: string;
  etag?: string;
  status?: string;
  updated?: string;
  summary?: string;
  location?: string;
  start?: GoogleTime;
  end?: GoogleTime;
  recurrence?: string[];
  recurringEventId?: string;
};
type Reply = { status: number; body: any };
export type GoogleHttp = (
  refreshToken: string,
  method: string,
  url: string,
  options?: { body?: object; ifMatch?: string },
) => Promise<Reply>;

const midnight = "00:00:00.000";
function toInstant(time: GoogleTime | undefined, zone: string) {
  return time?.date
    ? instantOf(time.date, midnight, zone)
    : new Date(time?.dateTime ?? NaN);
}
export function fromGoogle(e: GoogleEvent, zone: string): ExternalChange {
  const common = {
    eventId: e.id,
    revision: e.etag ?? "",
    modifiedAt: e.updated ? new Date(e.updated).toISOString() : null,
    ...(e.recurringEventId ? { seriesId: e.recurringEventId } : {}),
  };
  if (e.status === "cancelled") return { ...common, kind: "DELETE" };
  const start = toInstant(e.start, zone);
  const end = toInstant(e.end, zone);
  return {
    ...common,
    kind: "UPDATE",
    data: {
      title: (e.summary?.trim() || "(Başlıksız)").slice(0, 200),
      start: start.toISOString(),
      // Google allows events without a duration; appointments need one.
      end: new Date(
        Math.max(end.getTime(), start.getTime() + 60_000),
      ).toISOString(),
      location: (e.location?.trim() ?? "").slice(0, 300),
      // An occurrence carries no rule of its own.
      recurrence: e.recurringEventId
        ? undefined
        : fromRrule(e.recurrence, start, zone),
    },
  };
}
export function toGoogle(data: EventData, zone: string) {
  const start = wallClock(new Date(data.start), zone);
  const end = wallClock(new Date(data.end), zone);
  // Midnight to midnight is how an all-day event is stored.
  const allDay = start.time === midnight && end.time === midnight;
  const time = (at: typeof start, instant: string) =>
    allDay
      ? { date: at.day, dateTime: null, timeZone: null }
      : { date: null, dateTime: instant, timeZone: zone };
  return {
    summary: data.title,
    location: data.location,
    status: "confirmed",
    start: time(start, data.start),
    end: time(end, data.end),
    ...(data.recurrence === undefined
      ? {}
      : {
          recurrence: data.recurrence
            ? [toRrule(data.recurrence, zone, allDay)]
            : [],
        }),
  };
}

const revoked = (e: unknown) =>
  (e as { response?: { data?: { error?: string } } }).response?.data?.error ===
  "invalid_grant";

export function googleCalendar(options: {
  clientId: string;
  clientSecret: string;
  // Tests replace HTTP and the token exchange.
  http?: GoogleHttp;
}): CalendarProvider {
  const { clientId, clientSecret } = options;
  // One client per credential keeps the short-lived access token until it expires.
  const clients = new Map<string, OAuth2Client>();
  async function accessToken(refreshToken: string) {
    let client = clients.get(refreshToken);
    if (!client) {
      client = new OAuth2Client(clientId, clientSecret);
      client.setCredentials({ refresh_token: refreshToken });
      clients.set(refreshToken, client);
    }
    try {
      return (await client.getAccessToken()).token;
    } catch (e) {
      clients.delete(refreshToken);
      if (revoked(e)) throw new AccessRevoked();
      throw new Error("Google token refresh failed");
    }
  }
  const http: GoogleHttp =
    options.http ??
    (async (refreshToken, method, url, { body, ifMatch } = {}) => {
      const response = await fetch(url, {
        method,
        headers: {
          Authorization: "Bearer " + (await accessToken(refreshToken)),
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(ifMatch ? { "If-Match": ifMatch } : {}),
        },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
      return {
        status: response.status,
        body: await response.json().catch(() => null),
      };
    });
  const url = (eventId: string) => base + "/" + encodeURIComponent(eventId);
  function check(reply: Reply) {
    if (reply.status === 412) throw new PreconditionFailed();
    if (reply.status >= 400) throw new Error("Google Calendar " + reply.status);
    return reply.body;
  }
  const absent = (eventId: string): ExternalChange => ({
    eventId,
    revision: "",
    kind: "DELETE",
    absent: true,
    modifiedAt: null,
  });
  async function readEvent(acc: ProviderAccount, eventId: string) {
    const reply = await http(acc.refreshToken, "GET", url(eventId));
    if (reply.status === 404 || reply.status === 410) return absent(eventId);
    return fromGoogle(check(reply), acc.timeZone);
  }
  // The stored position also remembers how far recurring events were expanded.
  type Position = { token: string; until: string };
  function position(value: string | null): Position | null {
    try {
      return value ? JSON.parse(value) : null;
    } catch {
      return null;
    }
  }

  return {
    async connect(authCode, client: Connect["client"]) {
      const oauth = new OAuth2Client(
        clientId,
        clientSecret,
        // The browser popup uses "postmessage"; Android server codes use none.
        client === "web" ? "postmessage" : "",
      );
      const { tokens } = await oauth.getToken(authCode).catch(() => {
        throw new ConnectRejected("CODE");
      });
      if (!tokens.scope?.split(" ").includes(calendarScope))
        throw new ConnectRejected("SCOPE");
      if (!tokens.refresh_token) throw new ConnectRejected("REFRESH");
      const calendar = check(
        await http(tokens.refresh_token, "GET", base + "?maxResults=1"),
      );
      return {
        refreshToken: tokens.refresh_token,
        accountName: String(calendar.summary || "Google Takvim").slice(0, 200),
      };
    },
    async revoke(refreshToken) {
      clients.delete(refreshToken);
      await revokeGoogle("GOOGLE", refreshToken);
    },
    async listChanges(acc, nowInstant): Promise<ExternalChanges> {
      const now = Date.parse(nowInstant);
      async function read(query: Record<string, string>) {
        const changes: ExternalChange[] = [];
        let pageToken = "";
        for (;;) {
          const params = new URLSearchParams({
            // Occurrences are imported one by one, so any recurrence rule works.
            singleEvents: "true",
            maxResults: "2500",
            ...query,
            ...(pageToken ? { pageToken } : {}),
          });
          const reply = await http(
            acc.refreshToken,
            "GET",
            base + "?" + params,
          );
          if (reply.status === 410) return null;
          const page = check(reply);
          for (const e of page.items ?? [])
            changes.push(fromGoogle(e, acc.timeZone));
          if (!page.nextPageToken)
            return { changes, token: String(page.nextSyncToken ?? "") };
          pageToken = page.nextPageToken;
        }
      }
      const last = position(acc.syncToken);
      if (last?.token && Date.parse(last.until) - now > future / 2) {
        const result = await read({ syncToken: last.token });
        if (result)
          return {
            changes: result.changes,
            syncToken: JSON.stringify({ ...last, token: result.token }),
          };
      }
      // First import, an expired token (410), or occurrences that run out: read the window.
      const window = {
        from: new Date(now - past).toISOString(),
        to: new Date(now + future).toISOString(),
      };
      const result = await read({ timeMin: window.from, timeMax: window.to });
      if (!result) throw new Error("Google Calendar 410");
      return {
        changes: result.changes,
        syncToken: JSON.stringify({ token: result.token, until: window.to }),
        window,
      };
    },
    readEvent,
    async createEvent(acc, eventId, data) {
      const body = { id: eventId, ...toGoogle(data, acc.timeZone) };
      const reply = await http(acc.refreshToken, "POST", base, { body });
      if (reply.status === 409) return readEvent(acc, eventId);
      return fromGoogle(check(reply), acc.timeZone);
    },
    async updateEvent(acc, eventId, data, revision) {
      return fromGoogle(
        check(
          await http(acc.refreshToken, "PATCH", url(eventId), {
            body: toGoogle(data, acc.timeZone),
            ifMatch: revision,
          }),
        ),
        acc.timeZone,
      );
    },
    async deleteEvent(acc, eventId, revision) {
      const reply = await http(acc.refreshToken, "DELETE", url(eventId), {
        ifMatch: revision,
      });
      if (reply.status !== 404 && reply.status !== 410) check(reply);
    },
  };
}
