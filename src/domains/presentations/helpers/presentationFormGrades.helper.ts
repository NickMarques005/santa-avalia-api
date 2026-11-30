import { FormModel } from "@domains/forms/models/form.model";
import type { IPresentationSettings } from "@domains/presentations/models/presentation.model.types";

export const DEFAULT_PRESENTATION_MAX_GRADE = 10;

export interface PresentationGradeScale {
  maxGrade: number;
  passingGrade: number | null;
  /** "Padronizar notas dos formulários": as cópias usam a escala e o corte da apresentação. */
  syncFormGrades: boolean;
}

/** Escala efetiva — documentos antigos (sem os campos) ficam em 0–10 e padronizados. */
export const gradeScaleOf = (settings: IPresentationSettings | null | undefined): PresentationGradeScale => ({
  maxGrade: settings?.grading?.maxGrade ?? DEFAULT_PRESENTATION_MAX_GRADE,
  passingGrade: settings?.grading?.passingGrade ?? null,
  syncFormGrades: settings?.grading?.syncFormGrades !== false,
});

type CopyGradeFields = {
  _id: unknown;
  settings?: { evaluation?: { maxScore?: number | null; averageScore?: number | null; setAverageScore?: boolean | null } | null } | null;
  presentationGradeBackup?: { maxScore?: number | null; averageScore?: number | null; setAverageScore?: boolean | null } | null;
};

/** Separa o `$set` do `$unset`: campo numérico de settings sem valor sai do documento — `null` gravado quebra o PATCH do form. */
const toUpdate = (fields: Record<string, unknown>) => {
  const $set: Record<string, unknown> = {};
  const $unset: Record<string, ""> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === null && key.startsWith("settings.")) $unset[key] = "";
    else $set[key] = value;
  }
  return Object.keys($unset).length > 0 ? { $set, $unset } : { $set };
};

const loadCopies = (copyIds: string[]) =>
  FormModel.find({ _id: { $in: copyIds }, type: "presentation" })
    .select("settings.evaluation.maxScore settings.evaluation.averageScore settings.evaluation.setAverageScore presentationGradeBackup")
    .lean<CopyGradeFields[]>()
    .exec();

/**
 * Cópias passam a usar a escala da apresentação: nota máxima = `maxGrade`; média = nota de corte (ligada só quando
 * há corte). Na primeira vez, a escala original da cópia vai para `presentationGradeBackup` — é dela que
 * `restoreFormGradesOnCopies` devolve. `maxScore` é só a escala (as questões pesam em proporção), então trocar é seguro.
 */
export const applyPresentationGradesToCopies = async (copyIds: string[], scale: PresentationGradeScale): Promise<void> => {
  if (copyIds.length === 0) return;
  const copies = await loadCopies(copyIds);
  if (copies.length === 0) return;

  await FormModel.bulkWrite(
    copies.map((copy) => {
      const evaluation = copy.settings?.evaluation;
      const set: Record<string, unknown> = {
        "settings.evaluation.maxScore": scale.maxGrade,
        "settings.evaluation.setAverageScore": scale.passingGrade !== null,
        "settings.evaluation.averageScore": scale.passingGrade,
      };
      if (!copy.presentationGradeBackup) {
        set.presentationGradeBackup = {
          maxScore: evaluation?.maxScore ?? null,
          averageScore: evaluation?.averageScore ?? null,
          setAverageScore: evaluation?.setAverageScore ?? false,
        };
      }
      return { updateOne: { filter: { _id: copy._id }, update: toUpdate(set) } };
    }),
  );
};

/** Desfaz a padronização: cada cópia volta à escala/média que tinha antes e o backup some. */
export const restoreFormGradesOnCopies = async (copyIds: string[]): Promise<void> => {
  if (copyIds.length === 0) return;
  const copies = (await loadCopies(copyIds)).filter((copy) => copy.presentationGradeBackup);
  if (copies.length === 0) return;

  await FormModel.bulkWrite(
    copies.map((copy) => {
      const backup = copy.presentationGradeBackup!;
      const maxScore = backup.maxScore && backup.maxScore > 0 ? backup.maxScore : DEFAULT_PRESENTATION_MAX_GRADE;
      const average = backup.averageScore;
      const averageOk = typeof average === "number" && average > 0 && average < maxScore;
      const setAverageScore = !!backup.setAverageScore;
      return {
        updateOne: {
          filter: { _id: copy._id },
          update: toUpdate({
            "settings.evaluation.maxScore": backup.maxScore ?? null,
            "settings.evaluation.averageScore": setAverageScore && !averageOk ? Math.round((maxScore / 2) * 100) / 100 : (average ?? null),
            "settings.evaluation.setAverageScore": setAverageScore,
            presentationGradeBackup: null,
          }),
        },
      };
    }),
  );
};

/**
 * Depois de salvar as settings em rascunho: aplica ou desfaz conforme a chave. Fora do rascunho as cópias já têm
 * avaliações (escala travada) — a nota de corte nova vale só para o resultado.
 */
export const syncPresentationGradesOnCopies = async (
  copyIds: string[],
  previous: PresentationGradeScale,
  next: PresentationGradeScale,
): Promise<void> => {
  if (next.syncFormGrades) {
    const changed =
      !previous.syncFormGrades || previous.maxGrade !== next.maxGrade || previous.passingGrade !== next.passingGrade;
    if (changed) await applyPresentationGradesToCopies(copyIds, next);
    return;
  }
  if (previous.syncFormGrades) await restoreFormGradesOnCopies(copyIds);
};
