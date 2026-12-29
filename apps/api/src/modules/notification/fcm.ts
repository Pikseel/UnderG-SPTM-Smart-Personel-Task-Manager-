import { JWT } from "google-auth-library";
import type {
  ChannelType,
  DeviceData,
  NotificationChannel,
} from "../../../../../packages/contracts";

// The destination no longer exists; the registration must be removed.
export class InvalidDevice extends Error {}
export type Channels = Partial<Record<ChannelType, NotificationChannel>>;

type FcmError = {
  error?: {
    status?: string;
    details?: {
      errorCode?: string;
      fieldViolations?: { field?: string }[];
    }[];
  };
};
function invalidToken(status: number, body: FcmError) {
  const details = body.error?.details ?? [];
  if (status === 404) return true;
  return details.some(
    (d) =>
      d.errorCode === "UNREGISTERED" ||
      d.errorCode === "SENDER_ID_MISMATCH" ||
      d.fieldViolations?.some((v) => v.field === "message.token"),
  );
}
// FcmChannel and WebPushChannel (SS-12): both deliver through the FCM HTTP v1 API.
export function fcmChannels(options: {
  projectId: string;
  accessToken: () => Promise<string>;
  origin: string;
  request?: typeof fetch;
}): Channels {
  const { projectId, accessToken, origin, request = fetch } = options;
  const channel = (extra: object): NotificationChannel => ({
    async send(device: DeviceData, message) {
      const response = await request(
        `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`,
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + (await accessToken()),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: { token: device.token, notification: message, ...extra },
          }),
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (response.ok) return;
      const body: FcmError = await response.json().catch(() => ({}));
      if (invalidToken(response.status, body)) throw new InvalidDevice();
      throw new Error("FCM " + response.status);
    },
  });
  return {
    FCM: channel({
      android: { priority: "HIGH", notification: { channel_id: "reminders" } },
    }),
    WEB_PUSH: channel({
      webpush: {
        headers: { Urgency: "high" },
        // FCM accepts only HTTPS links.
        ...(origin.startsWith("https://")
          ? { fcm_options: { link: origin } }
          : {}),
      },
    }),
  };
}
// FCM_SERVICE_ACCOUNT holds the service account JSON, plain or base64. Without it the
// reminders are still scheduled, but there is no channel to deliver them.
export function loadChannels(value: string | undefined, origin: string) {
  if (!value?.trim()) return {};
  let account: {
    project_id?: string;
    client_email?: string;
    private_key?: string;
  };
  try {
    account = JSON.parse(
      value.trim().startsWith("{")
        ? value
        : Buffer.from(value, "base64").toString("utf8"),
    );
  } catch {
    throw new Error("FCM_SERVICE_ACCOUNT geçerli bir JSON değil.");
  }
  const { project_id, client_email, private_key } = account;
  if (!project_id || !client_email || !private_key)
    throw new Error("FCM_SERVICE_ACCOUNT alanları eksik.");
  const client = new JWT({
    email: client_email,
    key: private_key,
    scopes: ["https://www.googleapis.com/auth/firebase.messaging"],
  });
  return fcmChannels({
    projectId: project_id,
    origin,
    accessToken: async () => (await client.getAccessToken()).token ?? "",
  });
}
