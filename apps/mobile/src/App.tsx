import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import * as SecureStore from "expo-secure-store";
import {
  GoogleSignin,
  GoogleSigninButton,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from "@react-native-google-signin/google-signin";
import { useState } from "react";
import { ApiClient, useAccount } from "../../../packages/client-core";
import { screens, type Screen } from "../../../packages/contracts";
import { features } from "./features";

const webClientId = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID;
if (webClientId) GoogleSignin.configure({ webClientId });
const url =
  process.env.EXPO_PUBLIC_API_URL ||
  (__DEV__ ? "http://10.0.2.2:3000/api" : "");
if (!__DEV__ && !url.startsWith("https://"))
  throw new Error("HTTPS API adresi gerekli.");
const key = "sptm.session";
const api = new ApiClient(url, {
  get: () => SecureStore.getItemAsync(key),
  set: (token) => SecureStore.setItemAsync(key, token),
  async clear() {
    await SecureStore.deleteItemAsync(key);
    if (webClientId && GoogleSignin.hasPreviousSignIn()) {
      await GoogleSignin.signOut();
    }
  },
});
function Planner() {
  const [choosingAccount, setChoosingAccount] = useState(false);
  const {
    session,
    screen,
    navigate,
    busy,
    error,
    setError,
    signIn,
    signOut,
    updateTimeZone,
  } = useAccount(api);
  const Feature = features[screen];
  async function login() {
    if (choosingAccount || busy) return;
    setChoosingAccount(true);
    setError("");
    try {
      await GoogleSignin.hasPlayServices();
      const result = await GoogleSignin.signIn();
      if (!isSuccessResponse(result)) return;
      if (!result.data.idToken) {
        setError(
          "Kimlik doğrulanamadı. Web OAuth istemci kimliğini kontrol edin.",
        );
        return;
      }
      await signIn(result.data.idToken);
    } catch (error) {
      const code = isErrorWithCode(error) ? error.code : undefined;
      if (
        code === statusCodes.SIGN_IN_CANCELLED ||
        code === statusCodes.IN_PROGRESS
      )
        return;
      setError(
        code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE
          ? "Google Play Hizmetleri kullanılamıyor. Cihazdaki sürümü kontrol edin."
          : "Google ile giriş başlatılamadı. Bağlantıyı ve Android OAuth ayarlarını kontrol edin.",
      );
    } finally {
      setChoosingAccount(false);
    }
  }
  return (
    <SafeAreaView style={s.page}>
      <ScrollView contentContainerStyle={s.content}>
        <View style={s.row}>
          <Text style={s.logo}>✓✓ SPTM</Text>
          {session && (
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={signOut}
              style={s.button}
            >
              <Text style={s.label}>Çıkış yap</Text>
            </Pressable>
          )}
        </View>
        {error && (
          <Text accessibilityRole="alert" style={s.error}>
            {error}
          </Text>
        )}
        {session ? (
          <View style={s.body}>
            <Text style={s.text}>
              {session.name} · {session.timeZone}
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {(Object.keys(screens) as Screen[]).map((k) => (
                <Pressable
                  key={k}
                  accessibilityRole="button"
                  accessibilityState={{ selected: k === screen }}
                  onPress={() => navigate(k)}
                  style={[s.button, k === screen && s.selected]}
                >
                  <Text style={s.label}>{screens[k]}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <Text accessibilityRole="header" style={s.heading}>
              {screens[screen]}
            </Text>
            {Feature ? (
              <Feature
                api={api}
                session={session}
                navigate={navigate}
                updateTimeZone={updateTimeZone}
              />
            ) : (
              <View style={s.panel}>
                {screen === "today" && (
                  <Text style={s.label}>
                    {new Intl.DateTimeFormat("tr-TR", {
                      dateStyle: "full",
                      timeZone: session.timeZone,
                    }).format(new Date())}
                  </Text>
                )}
                <Text style={s.text}>Bu bölüm henüz kullanıma açılmadı.</Text>
              </View>
            )}
          </View>
        ) : (
          <View style={s.body}>
            <View style={s.art}>
              <View style={s.sun} />
              <View style={s.paper}>
                <Text style={s.logo}>Bugün</Text>
                <Text style={s.label}>✓ Günü planla</Text>
                <Text style={s.label}>✓ Öncelikleri belirle</Text>
                <Text style={s.label}>○ Kendine zaman ayır</Text>
              </View>
            </View>
            <Text accessibilityRole="header" style={s.heading}>
              Gününü sen planla.
            </Text>
            <Text style={s.text}>
              Görevlerin, hedeflerin ve alışkanlıkların tek bir yerde.
            </Text>
            {busy ? (
              <ActivityIndicator color="#245a46" />
            ) : webClientId ? (
              <GoogleSigninButton
                disabled={choosingAccount}
                size={GoogleSigninButton.Size.Wide}
                onPress={login}
              />
            ) : (
              <Text style={s.label}>
                Giriş için Google istemci kimliğini yapılandırın.
              </Text>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
export default function App() {
  return (
    <SafeAreaProvider>
      <Planner />
    </SafeAreaProvider>
  );
}
const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#faf9f4" },
  content: { padding: 24, gap: 32 },
  body: { gap: 24 },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  logo: {
    fontSize: 24,
    fontWeight: "800",
    letterSpacing: -1,
    color: "#1c493a",
  },
  heading: {
    fontSize: 44,
    fontWeight: "700",
    letterSpacing: -2,
    color: "#1c362e",
  },
  label: { fontSize: 16, fontWeight: "600", color: "#1c493a" },
  text: { fontSize: 18, lineHeight: 27, color: "#53655f" },
  error: { color: "#9c3324" },
  button: { padding: 14, borderRadius: 14 },
  selected: { backgroundColor: "#c8e2cb" },
  panel: { backgroundColor: "white", borderRadius: 16, padding: 24, gap: 12 },
  art: {
    backgroundColor: "#c8e2cb",
    borderRadius: 24,
    padding: 40,
    alignItems: "center",
    overflow: "hidden",
  },
  sun: {
    position: "absolute",
    width: 200,
    height: 200,
    borderRadius: 100,
    backgroundColor: "#ffce69",
    top: 14,
    right: 14,
  },
  paper: {
    padding: 24,
    gap: 14,
    backgroundColor: "#fffef8",
    borderRadius: 14,
    borderWidth: 2,
    borderColor: "#1c493a",
    transform: [{ rotate: "-7deg" }],
  },
});
