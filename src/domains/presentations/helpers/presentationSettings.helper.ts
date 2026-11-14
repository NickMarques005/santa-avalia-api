import { Types } from "mongoose";
import { BadRequestError, ConflictError } from "@utils/errors";
import { FormModel } from "@domains/forms/models/form.model";
import type { PresentationStatus } from "@app-types/features/presentation/presentation.types";
import type { PresentationSettingsInput } from "../dtos/presentation.dto";
import type { PresentationGradeScale } from "./presentationFormGrades.helper";

/**
 * Traduz o PATCH parcial de `settings` em `$set` por caminho (só o que veio muda) e aplica as travas por fase:
 * - modo de avaliação: só em rascunho;
 * - encerrada: só a nota de corte (a situação Aprovado/Reprovado é calculada na leitura);
 * - pesos: só formulários vinculados à apresentação, com pelo menos um peso > 0;
 * - nota máxima e "Padronizar notas": só em rascunho; a nota de corte fica entre 0 e a nota máxima (exclusive).
 */
export const buildPresentationSettingsUpdate = (
  status: PresentationStatus,
  settings: PresentationSettingsInput,
  linkedFormIds: string[],
  saved: PresentationGradeScale,
): Record<string, unknown> => {
  const set: Record<string, unknown> = {};
  const { evaluation, grading, forms } = settings;

  if (status === "finished") {
    const onlyPassingGrade =
      !evaluation &&
      !forms &&
      grading &&
      grading.formWeights === undefined &&
      grading.maxGrade === undefined &&
      grading.syncFormGrades === undefined &&
      grading.passingGrade !== undefined;
    if (!onlyPassingGrade) throw new ConflictError("Com a apresentação encerrada, só a nota de corte pode mudar.");
  }

  if (evaluation?.mode !== undefined) {
    if (status !== "draft") throw new ConflictError("O modo de avaliação só pode mudar antes de iniciar a apresentação.");
    set["settings.evaluation.mode"] = evaluation.mode;
  }
  if (evaluation?.projectTimerMinutes !== undefined) set["settings.evaluation.projectTimerMinutes"] = evaluation.projectTimerMinutes;
  if (evaluation?.allowEditAfterSubmit !== undefined) set["settings.evaluation.allowEditAfterSubmit"] = evaluation.allowEditAfterSubmit;

  if (grading?.maxGrade !== undefined || grading?.syncFormGrades !== undefined) {
    if (status !== "draft") throw new ConflictError("A nota máxima e a padronização das notas só mudam antes de iniciar.");
  }
  if (grading?.maxGrade !== undefined) set["settings.grading.maxGrade"] = grading.maxGrade;
  if (grading?.syncFormGrades !== undefined) set["settings.grading.syncFormGrades"] = grading.syncFormGrades;

  // Compara com o que fica valendo depois do PATCH (o que veio, ou o salvo).
  if (grading?.maxGrade !== undefined || grading?.passingGrade !== undefined) {
    const maxGrade = grading.maxGrade ?? saved.maxGrade;
    const passingGrade = grading.passingGrade !== undefined ? grading.passingGrade : saved.passingGrade;
    if (passingGrade !== null && passingGrade >= maxGrade) {
      throw new BadRequestError(`A nota de corte precisa ser menor que a nota máxima (${maxGrade}).`);
    }
  }
  if (grading?.passingGrade !== undefined) set["settings.grading.passingGrade"] = grading.passingGrade;
  if (grading?.formWeights !== undefined) {
    const weights = grading.formWeights;
    if (weights) {
      const linked = new Set(linkedFormIds);
      if (weights.some((w) => !linked.has(w.formId))) {
        throw new BadRequestError("Só dá para dar peso a formulários vinculados a esta apresentação.");
      }
      if (new Set(weights.map((w) => w.formId)).size !== weights.length) throw new BadRequestError("Formulário repetido nos pesos.");
      if (!weights.some((w) => w.weight > 0)) throw new BadRequestError("Dê peso maior que zero a pelo menos um formulário.");
    }
    set["settings.grading.formWeights"] = weights
      ? weights.map((w) => ({ formId: new Types.ObjectId(w.formId), weight: w.weight }))
      : null;
  }

  if (forms?.allowGeneralComment !== undefined) set["settings.forms.allowGeneralComment"] = forms.allowGeneralComment;
  return set;
};

/**
 * Comentário geral: as cópias dos forms são da apresentação, então a configuração é gravada NELAS — tela de avaliar,
 * envio e magic link leem o form como sempre. `null` = "conforme o formulário": cada cópia volta ao valor da origem.
 */
export const applyGeneralCommentToCopies = async (copyIds: string[], value: boolean | null): Promise<void> => {
  if (copyIds.length === 0) return;
  const path = "settings.evaluation.allowGeneralComment";
  if (value !== null) {
    await FormModel.updateMany({ _id: { $in: copyIds } }, { $set: { [path]: value } }).exec();
    return;
  }
  const copies = await FormModel.find({ _id: { $in: copyIds } }).select("originFormId").lean().exec();
  const originIds = copies.map((c) => (c as { originFormId?: unknown }).originFormId).filter(Boolean);
  const origins = await FormModel.find({ _id: { $in: originIds } }).select("settings.evaluation.allowGeneralComment").lean().exec();
  const originValue = new Map(origins.map((o) => [String(o._id), o.settings?.evaluation?.allowGeneralComment !== false]));
  await FormModel.bulkWrite(
    copies.map((copy) => ({
      updateOne: {
        filter: { _id: copy._id },
        update: { $set: { [path]: originValue.get(String((copy as { originFormId?: unknown }).originFormId)) ?? true } },
      },
    })),
  );
};
