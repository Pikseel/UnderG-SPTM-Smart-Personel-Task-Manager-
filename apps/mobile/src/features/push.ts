import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import { RequestError } from "../../../../packages/client-core";
import type { PushGateway } from "../../../../packages/client-core/calendar";

const key = "sptm.push";
// Reminders are shown while SPTM is open as well.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});
export const androidPush: PushGateway = {
  async current() {
    const { granted } = await Notifications.getPermissionsAsync();
    return granted ? SecureStore.getItemAsync(key) : null;
  },
  async enable() {
    // Android 13 asks for the permission only after a channel exists.
    await Notifications.setNotificationChannelAsync("reminders", {
      name: "Hatırlatmalar",
      importance: Notifications.AndroidImportance.HIGH,
    });
    const { granted } = await Notifications.requestPermissionsAsync();
    if (!granted) return null;
    const { data } = await Notifications.getDevicePushTokenAsync().catch(() => {
      // Fails without google-services.json in the build, or without Play Services.
      throw new RequestError(
        0,
        "PUSH",
        "Bu cihazda veya derlemede bildirimler kullanılamıyor.",
      );
    });
    await SecureStore.setItemAsync(key, data);
    return { token: data, channel: "FCM" };
  },
  async disable() {
    await SecureStore.deleteItemAsync(key);
    await Notifications.unregisterForNotificationsAsync();
  },
};
