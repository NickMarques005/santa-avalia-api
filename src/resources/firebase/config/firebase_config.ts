import admin from "firebase-admin";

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

console.log("✅ Firebase Admin inicializado com sucesso.");

export const firebaseAuth = admin.auth();       // Configuração de Autenticação
//export const firebaseDB = admin.database();   // Configuração do Database Storage