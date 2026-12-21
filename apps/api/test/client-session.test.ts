import test from "node:test";
import assert from "node:assert/strict";
import {
  ApiClient,
  RequestError,
  type TokenStore,
} from "../../../packages/client-core";

function mobile() {
  let token: string | null = null;
  let resets = 0;
  const store: TokenStore = {
    async get() {
      return token;
    },
    async set(value) {
      token = value;
    },
    async clear() {
      token = null;
    },
  };
  const api = new ApiClient("/api", store);
  api.onExpired = () => {
    resets++;
  };
  return { api, store, resets: () => resets };
}

test("Android oturumu Bearer kullanır ve çevrimdışı çıkışta temizlenir", async (t) => {
  const { api, store, resets } = mobile();
  const calls = t.mock.method(
    globalThis,
    "fetch",
    async (url: string, init: RequestInit) => {
      assert.equal(init.credentials, "omit");
      if (url === "/api/auth/google") {
        assert.deepEqual(JSON.parse(String(init.body)), {
          client: "android",
          googleIdToken: "google-test",
        });
        return Response.json({
          session: { id: "owner" },
          token: "test-bearer",
        });
      }
      assert.equal(url, "/api/session");
      assert.equal(
        new Headers(init.headers).get("Authorization"),
        "Bearer test-bearer",
      );
      return Response.json({ id: "owner" });
    },
  );
  await api.signIn("google-test");
  assert.equal(await store.get(), "test-bearer");
  assert.equal((await api.call("session", undefined, undefined)).id, "owner");
  calls.mock.mockImplementation(async () => {
    throw new Error("offline");
  });
  await api.signOut();
  assert.equal(await store.get(), null);
  assert.equal(resets(), 1);
});

test("Android 401 yanıtında oturumu kapatır, sürüm çakışmasında korur", async (t) => {
  const { api, store, resets } = mobile();
  await store.set("token");
  let status = 409;
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { code: "TEST", message: "test" } }, { status }),
  );
  const read = () => api.call("getSettings", undefined, undefined);
  await assert.rejects(read(), RequestError);
  assert.equal(await store.get(), "token");
  assert.equal(resets(), 0);
  status = 401;
  await assert.rejects(read(), RequestError);
  assert.equal(await store.get(), null);
  assert.equal(resets(), 1);
});

test("Web oturumu çerez silme yanıtından sonra kapanır", async (t) => {
  const api = new ApiClient("/api");
  let resets = 0;
  api.onExpired = () => {
    resets++;
  };
  let offline = true;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "/api/auth/logout");
    assert.equal(init.credentials, "include");
    assert.equal(init.method, "POST");
    assert.equal(new Headers(init.headers).has("Authorization"), false);
    if (offline) throw new Error("offline");
    return new Response(null, { status: 204 });
  });
  await assert.rejects(api.signOut(), /offline/);
  assert.equal(resets, 0);
  offline = false;
  await api.signOut();
  assert.equal(resets, 1);
});
