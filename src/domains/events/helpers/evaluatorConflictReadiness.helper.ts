import { conflictKey } from "@domains/evaluations/utils/evaluatorConflict.helper";

/**
 * Itens do blocker `evaluator_is_project_member` da prontidão de publicação (Fase 4a-5): avaliadores integrantes do
 * grupo do projeto que avaliariam. A criação/edição do vínculo já barra; isto pega dado anterior à regra ou grupo
 * que ganhou o avaliador depois. Função PURA — `conflicts` vem de `loadConflictedPairs`.
 */
export interface ConflictReadinessItem {
    id: string;
    name: string;
    detail: string;
}

export const buildEvaluatorConflictItems = (
    assignments: { projectId: unknown; gradedEvaluators?: { userId: unknown; name?: string | null }[] }[],
    conflicts: Set<string>,
    projectName: Map<string, string>,
): ConflictReadinessItem[] => {
    if (conflicts.size === 0) return [];
    // Um item por par projeto×avaliador: a chave do Map deduplica o mesmo avaliador em 2 vínculos do mesmo projeto.
    const items = new Map<string, ConflictReadinessItem>();
    for (const assignment of assignments) {
        const projectId = String(assignment.projectId);
        for (const evaluator of assignment.gradedEvaluators ?? []) {
            const userId = String(evaluator.userId);
            const key = conflictKey(projectId, userId);
            if (!conflicts.has(key)) continue;
            items.set(key, { id: key, name: evaluator.name ?? userId, detail: projectName.get(projectId) ?? projectId });
        }
    }
    return Array.from(items.values());
};
