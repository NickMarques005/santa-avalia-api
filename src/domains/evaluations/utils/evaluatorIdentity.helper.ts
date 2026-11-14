/**
 * Identidade de quem avaliou: membro (`evaluatorId`) OU avaliador externo por magic link (`external`, sem conta).
 * Fonte única para agrupar/contar/rotular avaliadores — `String(row.evaluatorId)` vira "null" para externo e junta
 * todos os externos num avaliador só. Ver docs/plans/PLANO_AVALIADOR_EXTERNO.md (X4).
 */

export interface EvaluatorIdentityRow {
    evaluatorId?: unknown;
    external?: { inviteId?: unknown; name?: string | null } | null;
    invite?: { inviteId?: unknown; name?: string | null } | null;
}

export const EXTERNAL_KEY_PREFIX = "external:";

export const isExternalEvaluation = (row: EvaluatorIdentityRow): boolean => !row.evaluatorId && !!row.external?.inviteId;

/**
 * Avaliou pelo link do convite COM a própria conta (Parte B do PLANO_CONVITE_AVALIACAO_V2): identidade = User, mas
 * continua "bônus" — fora de esperados, pendências e lembretes, como o externo.
 */
export const isInvitedAccountEvaluation = (row: EvaluatorIdentityRow): boolean => !!row.evaluatorId && !!row.invite?.inviteId;

/** Chave estável por avaliador: id do User, ou `external:<inviteId>` (um por convite). */
export const evaluatorKeyOf = (row: EvaluatorIdentityRow): string =>
    row.evaluatorId ? String(row.evaluatorId) : row.external?.inviteId ? `${EXTERNAL_KEY_PREFIX}${String(row.external.inviteId)}` : "";

/** Id do User avaliador; `null` para externo (não recebe notificação in-app, não tem perfil). */
export const memberEvaluatorIdOf = (row: EvaluatorIdentityRow): string | null => (row.evaluatorId ? String(row.evaluatorId) : null);

/** Nome exibível do externo (o do convite); `null` para membro (o nome vem do User). */
export const externalEvaluatorNameOf = (row: EvaluatorIdentityRow): string | null =>
    isExternalEvaluation(row) ? (row.external?.name ?? "Avaliador externo") : null;

/**
 * Filtro Mongo: só avaliações de membros DESIGNADOS (lembretes, "falta pouco", pendências, avisos de ciclo de vida).
 * Fica de fora o externo (sem conta) e quem avaliou por convite com conta (`invite`, bônus — não é pendência).
 */
export const MEMBER_EVALUATIONS_FILTER = { evaluatorId: { $type: "objectId" }, invite: null } as const;

/** Expressão de agregação equivalente a `evaluatorKeyOf` — para `$group` por avaliador. */
export const EVALUATOR_KEY_EXPR = { $ifNull: ["$evaluatorId", "$external.inviteId"] } as const;

/** Campos que todo `select` precisa trazer para `evaluatorKeyOf`/`externalEvaluatorNameOf` funcionarem. */
export const EVALUATOR_IDENTITY_FIELDS = "evaluatorId external invite";
