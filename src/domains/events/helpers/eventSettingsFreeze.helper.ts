import { deepEqual } from "@utils/helpers/compare/deepEqual.helper";

/**
 * Configurações que se congelam quando o evento termina (encerrado, concluído ou cancelado): são as que valem
 * DURANTE o evento (inscrição, prazos, formulário) ou que definem como a nota é calculada — mudar depois
 * reescreveria o resultado de quem já foi avaliado. Ficam livres: visibilidade, permissões, exibição pública,
 * notificações, feedback, colaboração, relatórios, o prazo de edição dos projetos (`submissions`: precisa poder ser
 * ajustado com o evento publicado) e o que só controla divulgação (`evaluation.anonymous`,
 * `evaluation.feedbackVisibleToPublic`) — pós-evento é justamente quando se ajusta o que sai ao público.
 */
const FROZEN_GROUPS = ["registration", "formBuilder"] as const;
const FROZEN_EVALUATION_KEYS = ["sessionMode", "multipleRounds", "consolidationMethod", "outlierThresholdPoints"] as const;

type SettingsLike = Record<string, unknown> | null | undefined;

// Valor efetivo de uma chave de avaliação ausente/null: método = média simples; limite de outlier = desligado.
// Sem isto o front reenviar `null`/o padrão contra o "nunca definido" contaria como mudança.
const UNSET_EVALUATION_VALUES: Partial<Record<(typeof FROZEN_EVALUATION_KEYS)[number], unknown>> = {
  consolidationMethod: "simpleMean",
  outlierThresholdPoints: null,
};

export const effectiveEvaluationValue = (key: (typeof FROZEN_EVALUATION_KEYS)[number], value: unknown) =>
  value ?? UNSET_EVALUATION_VALUES[key];

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {};

/**
 * Grupos/chaves congelados que o payload realmente MUDA (reenviar o valor atual é inofensivo — o front manda o
 * formulário inteiro). Vazio = nada bloqueado.
 */
export const findFrozenSettingsChanges = (current: SettingsLike, dto: SettingsLike): string[] => {
  const currentSettings = asRecord(current);
  const incoming = asRecord(dto);
  const changed: string[] = [];

  for (const group of FROZEN_GROUPS) {
    const next = asRecord(incoming[group]);
    const prev = asRecord(currentSettings[group]);
    if (Object.keys(next).some((key) => !deepEqual(next[key], prev[key]))) changed.push(group);
  }

  const nextEvaluation = asRecord(incoming.evaluation);
  const prevEvaluation = asRecord(currentSettings.evaluation);
  for (const key of FROZEN_EVALUATION_KEYS) {
    if (
      nextEvaluation[key] !== undefined &&
      !deepEqual(effectiveEvaluationValue(key, nextEvaluation[key]), effectiveEvaluationValue(key, prevEvaluation[key]))
    ) {
      changed.push(`evaluation.${key}`);
    }
  }

  return changed;
};
