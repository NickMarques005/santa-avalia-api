import admin from "firebase-admin";

let isFirebaseInitialized = false;

export const initializeFirebase = async () => {
    if (isFirebaseInitialized) {
       console.log("⚠️ (firebase) Firebase Admin já foi inicializado.");
        return;
    }

    const firebaseBase64 = process.env.FIREBASE_CREDENTIALS_BASE64;

    if (!firebaseBase64) {
        throw new Error("FIREBASE_CREDENTIALS_BASE64 não foi definido no .env");
    }

    const serviceAccount = JSON.parse(
        Buffer.from(firebaseBase64, "base64").toString("utf8")
    );

    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
    });

    console.log("🔥 (firebase) Firebase Admin inicializado com sucesso.");
    isFirebaseInitialized = true;
};

export const firebaseAuth = () => {
    if (!isFirebaseInitialized) {
        throw new Error("Firebase não foi inicializado. Execute initializeFirebase() primeiro.");
    }
    return admin.auth();
};

// FCM (Web Push) — mesmo app/credencial do Auth; o Admin SDK usa a API HTTP v1.
export const firebaseMessaging = () => {
    if (!isFirebaseInitialized) {
        throw new Error("Firebase não foi inicializado. Execute initializeFirebase() primeiro.");
    }
    return admin.messaging();
};