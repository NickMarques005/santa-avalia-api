import { ConflictError } from "@utils/errors";
import type { IFormSettings } from "@app-types/models/form.model.types";

/**
 * Estrutura (seções, perguntas, pontuação) só é editável enquanto o form está
 * em `draft`. Respostas de Evaluation apontam para `questionId`/`sectionId` e a
 * nota é calculada a partir do scoring do form (Evaluation não fixa versão), então
 * mexer na estrutura de um form publicado orfana respostas ou muda notas
 * retroativamente. `archived` também trava: só existe a partir de `published`,
 * com respostas preservadas — o caminho de volta é `restoreFormService` (→ draft).
 *
 * Metadados (título, descrição, tema, cabeçalho, miniatura) continuam editáveis.
 */
export const isFormStructureLocked = (status: string | null | undefined): boolean =>
  status === "published" || status === "archived";

export const assertFormStructureEditable = (status: string | null | undefined): void => {
  if (status === "published") {
    throw new ConflictError(
      "Formulário publicado não permite alterar seções, perguntas nem pontuação — despublique-o primeiro.",
    );
  }
  if (status === "archived") {
    throw new ConflictError(
      "Formulário arquivado não permite alterar seções, perguntas nem pontuação — restaure-o primeiro.",
    );
  }
};

type SettingsLike = Partial<IFormSettings> | null | undefined;

/**
 * Subconjunto de `settings` que muda COMO o form é pontuado/agregado
 * (`evaluation.*` e `reports.aggregationMethod`). Construído com chaves em
 * ordem fixa e `?? null` pra comparar por JSON sem falso positivo por ordem/undefined.
 * As demais opções (experiência, visibilidade, notificações) seguem editáveis.
 */
export const pickScoringSettings = (settings: SettingsLike): string =>
  JSON.stringify({
    scoringMode: settings?.evaluation?.scoringMode ?? null,
    maxScore: settings?.evaluation?.maxScore ?? null,
    setAverageScore: settings?.evaluation?.setAverageScore ?? null,
    averageScore: settings?.evaluation?.averageScore ?? null,
    requireJustificationBelowAverage: settings?.evaluation?.requireJustificationBelowAverage ?? null,
    showWeightsToEvaluator: settings?.evaluation?.showWeightsToEvaluator ?? null,
    // Ausente ≡ false (default): um form antigo sem o campo não "muda" quando o front passa a enviar `false`.
    requireManualFinalGrade: settings?.evaluation?.requireManualFinalGrade ?? false,
    aggregationMethod: settings?.reports?.aggregationMethod ?? null,
  });
