// Shows reminders sent through FCM while SPTM is closed or in the background (SS-12).
self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data?.json().notification ?? {};
  } catch {
    // A payload without a readable message still needs a visible notification.
  }
  event.waitUntil(
    self.registration.showNotification(message.title || "SPTM", {
      body: message.body || "Yeni bir hatırlatman var.",
      lang: "tr",
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((open) =>
        open[0] ? open[0].focus() : self.clients.openWindow("/"),
      ),
  );
});
