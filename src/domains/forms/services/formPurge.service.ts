import { IFormHeader, IFormSection } from "@domains/forms/models/form.model.types";
import { AssetService } from "@domains/assets/services/asset.service";
import { extractImageIdsFromDocument } from "@domains/assets/helpers/extractImageIdsFromDocument.helper";
import { FormVersionRepository } from "@domains/formVersions/repositories/formVersion.repository";
import { FormBinRepository } from "../repositories/formBin.repository";

// Mesma ordem de `clearFormVersionsService` (libera os assets e só então apaga), direto pelo repositório: o serviço
// de versões depende de `form.services`, que usa esta purga.
const clearFormVersions = async (formId: string) => {
  const versions = await FormVersionRepository.findAll(formId);
  if (versions.length === 0) return;
  await Promise.all(
    versions.map((version: any) =>
      AssetService.decrementRefs(
        extractImageIdsFromDocument({
          sections: version.sections as IFormSection[] | undefined,
          header: version.header as IFormHeader | undefined,
          formSnapshot: version.formSnapshot,
        }),
      ),
    ),
  );
  await FormVersionRepository.deleteAll(formId);
};

export interface PurgeableForm {
  _id: unknown;
  sections?: unknown;
  header?: unknown;
  formSnapshot?: { url: string; imageId: string | null } | null;
  revisionDraft?: { sections?: unknown } | null;
}

const releaseFormAssets = async (form: PurgeableForm) => {
  const refs = [
    ...extractImageIdsFromDocument({
      sections: form.sections as IFormSection[] | undefined,
      header: form.header as IFormHeader | undefined,
      formSnapshot: form.formSnapshot,
    }),
    ...extractImageIdsFromDocument({ sections: form.revisionDraft?.sections as IFormSection[] | undefined }),
  ];
  await AssetService.decrementRefs(refs);
};

/**
 * Apagamento DEFINITIVO de formulários (lixeira: excluir definitivamente, esvaziar, purga diária; e as remoções
 * internas imediatas de `hardDeleteFormService`): versões
 * (que liberam os próprios assets), assets do form/rascunho de revisão/snapshot e, por último, o documento — nessa
 * ordem, para nunca sobrar asset preso a um form que não existe mais. Os vínculos já foram desfeitos ao mover para a
 * lixeira. Item que falha ao liberar assets fica na lixeira (tenta de novo na próxima purga) e não derruba o lote.
 */
export const purgeForms = async (forms: PurgeableForm[]): Promise<number> => {
  if (forms.length === 0) return 0;

  const released = await Promise.allSettled(
    forms.map(async (form) => {
      await clearFormVersions(String(form._id));
      await releaseFormAssets(form);
      return form._id;
    }),
  );

  const ids = released
    .filter((r): r is PromiseFulfilledResult<unknown> => r.status === "fulfilled")
    .map((r) => r.value as string);
  if (ids.length === 0) return 0;

  const { deletedCount } = await FormBinRepository.deleteDocuments(ids);
  return deletedCount ?? 0;
};
