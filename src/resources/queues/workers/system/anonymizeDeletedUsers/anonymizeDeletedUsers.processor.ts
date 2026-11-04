import { Job } from "bullmq";
import { firebaseAuthService } from "@resources/firebase";
import { findUsersPendingAnonymization } from "@domains/users/repositories/user.repository";
import { anonymizeBinUsersByIds } from "@domains/admin/repositories/adminUserBin.repository";

/** Prazo de retenção da conta excluída (documentado na Política de Privacidade). */
export const ANONYMIZATION_RETENTION_DAYS = 30;

const isFirebaseNotFound = (err: unknown) => (err as { code?: string })?.code === "auth/user-not-found";

/** O soft delete zera o uid no Mongo; nesse caso a conta Firebase é localizada pelo e-mail. */
const deleteFirebaseAccount = async (user: { uid?: string; email: string }) => {
  try {
    const uid = user.uid || (await firebaseAuthService.userManagement.getUserByEmail(user.email)).uid;
    await firebaseAuthService.userManagement.deleteUser(uid);
  } catch (err) {
    if (!isFirebaseNotFound(err)) throw err;
  }
};

export const anonymizeDeletedUsersProcessor = async (_job?: Job) => {
  const isDryRun = process.env.USER_ANONYMIZATION_DRY_RUN !== "false";

  console.log(
    `🧹 (anonymize-users) Iniciando anonimização de contas excluídas (modo: ${
      isDryRun ? "DRY RUN — nenhuma alteração será feita" : "REAL — remoção definitiva"
    })...`,
  );

  const cutoff = new Date(Date.now() - ANONYMIZATION_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const candidates = await findUsersPendingAnonymization(cutoff);

  if (candidates.length === 0) {
    console.log("✅ (anonymize-users) Nenhuma conta elegível.");
    return { anonymized: 0 };
  }

  if (isDryRun) {
    for (const user of candidates) console.log(`   [DRY RUN] anonimizaria: ${user.email}`);
    console.log(`✅ (anonymize-users) Dry run concluído — ${candidates.length} elegível(is), 0 alterada(s).`);
    return { anonymized: 0 };
  }

  let anonymized = 0;
  for (const user of candidates) {
    try {
      await deleteFirebaseAccount(user);
      await anonymizeBinUsersByIds([String(user._id)]);
      anonymized++;
    } catch (err) {
      console.error(`⚠️ (anonymize-users) Falha ao anonimizar ${user.email}, pulando nesta execução:`, err);
    }
  }

  console.log(`✅ (anonymize-users) ${anonymized} conta(s) anonimizada(s).`);
  return { anonymized };
};
