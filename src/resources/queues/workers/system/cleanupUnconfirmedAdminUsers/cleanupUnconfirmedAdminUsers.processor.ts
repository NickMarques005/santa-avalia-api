import { Job } from "bullmq";
import { firebaseAuthService } from "@resources/firebase";
import {
  findUnconfirmedAdminCreatedUsersOlderThan,
  hardDeleteUserById,
} from "@domains/users/repositories/user.repository";
import { deleteVerificationTokensByUserId } from "@domains/auth/repositories/verificationToken.repository";

const ELIGIBILITY_DAYS = 30;

export const cleanupUnconfirmedAdminUsersProcessor = async (_job: Job) => {
  const isDryRun = process.env.ADMIN_USER_CLEANUP_DRY_RUN !== "false";

  console.log(
    `🧹 (cleanup-admin-users) Iniciando limpeza de contas admin não confirmadas (modo: ${
      isDryRun ? "DRY RUN — nenhuma remoção será feita" : "REAL — remoção definitiva"
    })...`,
  );

  const cutoff = new Date(Date.now() - ELIGIBILITY_DAYS * 24 * 60 * 60 * 1000);
  const candidates = await findUnconfirmedAdminCreatedUsersOlderThan(cutoff);

  if (candidates.length === 0) {
    console.log("✅ (cleanup-admin-users) Nenhuma conta elegível para remoção.");
    return;
  }

  console.log(
    `🔍 (cleanup-admin-users) ${candidates.length} conta(s) elegível(is) (criada(s) antes de ${cutoff.toISOString()}, nunca confirmada(s)).`,
  );

  if (isDryRun) {
    for (const user of candidates) {
      console.log(
        `   [DRY RUN] removeria: ${user.email} (uid: ${user.uid}, criado em ${user.createdAt?.toISOString()})`,
      );
    }
    console.log("✅ (cleanup-admin-users) Dry run concluído — 0 conta(s) removida(s) de fato.");
    return;
  }

  let removed = 0;

  for (const user of candidates) {
    try {
      await firebaseAuthService.userManagement.deleteUser(user.uid);
    } catch (err) {
      console.error(
        `⚠️ (cleanup-admin-users) Falha ao remover conta Firebase de ${user.email} (uid: ${user.uid}), pulando nesta execução:`,
        err,
      );
      continue;
    }

    try {
      await hardDeleteUserById(user._id.toString());
      await deleteVerificationTokensByUserId(user._id.toString());
      removed++;
    } catch (err) {
      console.error(
        `⚠️ (cleanup-admin-users) Conta Firebase de ${user.email} foi removida, mas falhou ao limpar Mongo/token:`,
        err,
      );
    }
  }

  console.log(`✅ (cleanup-admin-users) ${removed} conta(s) removida(s) definitivamente.`);
};
