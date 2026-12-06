import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";

const clientConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
};

export const isFirebaseWebConfigured = Boolean(clientConfig.apiKey && clientConfig.authDomain && clientConfig.projectId && clientConfig.appId);
let app: FirebaseApp | null = null;

function getClientApp(): FirebaseApp | null {
  if (!isFirebaseWebConfigured) return null;
  if (app) return app;
  app = getApps().length ? getApp() : initializeApp(clientConfig);
  return app;
}

export function getClientDb(): Firestore | null {
  const current = getClientApp();
  return current ? getFirestore(current) : null;
}

export function getClientAuth(): Auth | null {
  const current = getClientApp();
  return current ? getAuth(current) : null;
}
