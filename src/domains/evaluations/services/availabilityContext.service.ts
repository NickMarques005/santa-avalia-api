import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import { ProjectSessionAssignmentRepository } from "@domains/eventSessions/repositories/projectSessionAssignment.repository";
import { EventSessionRepository } from "@domains/eventSessions/repositories/eventSession.repository";
import type { SessionWindow } from "../utils/evaluationAvailability.helper";

// Módulo próprio (só repositórios): o painel do live e o resumo de avaliações precisam da janela das sessões sem
// puxar o grafo do serviço de avaliações.
export type AvailabilityContext = Map<string, { restricted: boolean; window: (SessionWindow & { title?: string | null; location?: string | null }) | null }>;

/**
 * Flag de restrição + janela da sessão de cada vínculo, em lote (3 queries, não 1 por avaliação). Vínculo sem
 * sessão fica com `window: null` (nada a restringir). Base da disponibilidade derivada (plano 2.D).
 */
export const loadAvailabilityContext = async (formAssignmentIds: string[]): Promise<AvailabilityContext> => {
    const ids = Array.from(new Set(formAssignmentIds));
    const context: AvailabilityContext = new Map();
    if (ids.length === 0) return context;

    const [assignments, sessionAssignments] = await Promise.all([
        FormAssignmentRepository.findRestrictionByIds(ids),
        ProjectSessionAssignmentRepository.findByFormAssignmentIds(ids),
    ]);
    const sessions = sessionAssignments.length
        ? await EventSessionRepository.findByIds(sessionAssignments.map((sa) => sa.eventSessionId))
        : [];
    const sessionById = new Map(sessions.map((session: any) => [String(session._id), session]));
    const sessionByAssignmentId = new Map(
        sessionAssignments.map((sa) => [String(sa.formAssignmentId), sessionById.get(String(sa.eventSessionId))]),
    );

    for (const assignment of assignments) {
        const session = sessionByAssignmentId.get(String(assignment._id));
        context.set(String(assignment._id), {
            restricted: assignment.restrictedToSessionPeriod ?? true,
            window: session ? { startsAt: session.startsAt, endsAt: session.endsAt, title: session.title ?? null, location: session.location ?? null } : null,
        });
    }
    return context;
};
