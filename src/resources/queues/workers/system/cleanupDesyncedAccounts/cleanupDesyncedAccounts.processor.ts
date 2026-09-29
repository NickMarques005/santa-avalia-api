import { Job } from "bullmq";
import { firebaseAuthService } from "@resources/firebase";
import {
  findAllUsersForSyncCheck,
  hardDeleteUserById,
} from "@domains/users/repositories/user.repository";
import { deleteVerificationTokensByUserId } from "@domains/auth/repositories/verificationToken.repository";

const FIREBASE_LIST_PAGE_SIZE = 1000;

interface FirebaseUserRef {
  uid: string;
  email: string | undefined;
}

const listAllFirebaseUsers = async (): Promise<FirebaseUserRef[]> => {
  const users: FirebaseUserRef[] = [];
  let pageToken: string | undefined;

  do {
    const result = await firebaseAuthService.userManagement.listUsers(
      FIREBASE_LIST_PAGE_SIZE,
      pageToken,
    );
    for (const u of result.users) {
      users.push({ uid: u.uid, email: u.email });
    }
    pageToken = result.pageToken;
  } while (pageToken);

  return users;
};

export const cleanupDesyncedAccountsProcessor = async (_job: Job) => {
  const isDryRun = process.env.ACCOUNT_SYNC_CLEANUP_DRY_RUN !== "false";

  console.log(
    `🧹 (cleanup-desynced) Iniciando reconciliação Firebase/Mongo (modo: ${
      isDryRun ? "DRY RUN — nenhuma remoção será feita" : "REAL — remoção definitiva"
    })...`,
  );

  const [firebaseUsers, mongoUsers] = await Promise.all([
    listAllFirebaseUsers(),
    findAllUsersForSyncCheck(),
  ]);

  const firebaseUidSet = new Set(firebaseUsers.map((u) => u.uid));

  const mongoUidSet = new Set<string>();
  const mongoEmailSet = new Set<string>();
  for (const u of mongoUsers) {
    if (u.uid && u.uid.trim() !== "") mongoUidSet.add(u.uid);
    if (u.email) mongoEmailSet.add(u.email.toLowerCase());
  }

  // Direção 1: conta Firebase sem nenhum doc Mongo correspondente (por uid OU email —
  // autoexclusão limpa o uid no Mongo mas mantém o email, então isso nunca conta como órfã).
  const firebaseOrphans = firebaseUsers.filter(
    (u) =>
      !mongoUidSet.has(u.uid) &&
      !(u.email && mongoEmailSet.has(u.email.toLowerCase())),
  );

  // Direção 2: doc Mongo com uid preenchido, não anonimizado (exclusão definitiva da
  // lixeira usa uid sentinela `deleted_<id>` de propósito), cujo uid não existe no Firebase.
  const mongoOrphans = mongoUsers.filter(
    (u) => !u.isAnonymized && u.uid && u.uid.trim() !== "" && !firebaseUidSet.has(u.uid),
  );

  console.log(
    `🔍 (cleanup-desynced) ${firebaseOrphans.length} conta(s) órfã(s) no Firebase (sem Mongo correspondente); ${mongoOrphans.length} documento(s) Mongo dessincronizado(s) (uid sem conta Firebase).`,
  );

  if (firebaseOrphans.length === 0 && mongoOrphans.length === 0) {
    console.log("✅ (cleanup-desynced) Nenhuma dessincronização encontrada.");
    return;
  }

  if (isDryRun) {
    for (const u of firebaseOrphans) {
      console.log(`   [DRY RUN] removeria do Firebase: uid ${u.uid} (email: ${u.email ?? "sem email"})`);
    }
    for (const u of mongoOrphans) {
      console.log(`   [DRY RUN] removeria do Mongo: ${u.email} (uid: ${u.uid})`);
    }
    console.log("✅ (cleanup-desynced) Dry run concluído — 0 conta(s) removida(s) de fato.");
    return;
  }

  let removedFromFirebase = 0;
  for (const u of firebaseOrphans) {
    try {
      await firebaseAuthService.userManagement.deleteUser(u.uid);
      removedFromFirebase++;
    } catch (err) {
      console.error(
        `⚠️ (cleanup-desynced) Falha ao remover conta órfã do Firebase (uid: ${u.uid}):`,
        err,
      );
    }
  }

  let removedFromMongo = 0;
  for (const u of mongoOrphans) {
    try {
      await hardDeleteUserById(u._id.toString());
      await deleteVerificationTokensByUserId(u._id.toString());
      removedFromMongo++;
    } catch (err) {
      console.error(
        `⚠️ (cleanup-desynced) Falha ao remover documento Mongo dessincronizado (${u.email}):`,
        err,
      );
    }
  }

  console.log(
    `✅ (cleanup-desynced) ${removedFromFirebase} conta(s) removida(s) do Firebase, ${removedFromMongo} documento(s) removido(s) do Mongo.`,
  );
};
