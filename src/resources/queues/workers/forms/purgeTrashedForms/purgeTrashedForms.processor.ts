import { Job } from "bullmq";
import { FormBinRepository } from "@domains/forms/repositories/formBin.repository";
import { purgeForms } from "@domains/forms/services/formPurge.service";
import { FORM_TRASH_PURGE_BATCH } from "@domains/forms/constants/formTrash.constants";

/**
 * Formulários na lixeira com o prazo vencido (`trashExpiresAt`) → purga definitiva, em lotes. Só olha esse campo:
 * form excluído antes da lixeira existir fica intocado até a migração que preenche o prazo.
 */
export const purgeTrashedFormsProcessor = async (_job: Job) => {
  const filter = { isDeleted: true, trashExpiresAt: { $ne: null, $lte: new Date() } };
  let purged = 0;

  for (;;) {
    const batch = await FormBinRepository.findBatchForPurge(filter, FORM_TRASH_PURGE_BATCH);
    if (batch.length === 0) break;

    const deleted = await purgeForms(batch);
    purged += deleted;
    // Sem progresso (nada apagado) = não repetir o mesmo lote para sempre.
    if (deleted === 0 || batch.length < FORM_TRASH_PURGE_BATCH) break;
  }

  if (purged > 0) console.log(`🧹 (forms) ${purged} formulário(s) da lixeira purgado(s) após o prazo.`);
  return purged;
};
