import { evaluateAvailability, type SessionWindow } from "./evaluationAvailability.helper";

/**
 * Montagem PURA do bundle do detalhe da avaliação (Fase 4a-6). Cada função recebe documentos já lidos do Mongo e devolve
 * só o que a tela de avaliar precisa — privacidade por construção: o avaliador NUNCA recebe e-mail/RA do grupo do
 * projeto, peso de consolidação nem andamento dos demais avaliadores (mesma regra do live, 3a #1).
 */

const toIso = (value: Date | string | null | undefined): string | null => {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const latestIso = (a: Date | string | null | undefined, b: Date | string | null | undefined): string | null => {
    const first = toIso(a);
    const second = toIso(b);
    if (first && second) return first > second ? first : second; // ISO UTC compara como string
    return first ?? second;
};

export interface DetailEventSource {
    id: string;
    name: string;
    slug?: string | null;
    status?: string | null;
    image?: { url?: string | null } | null;
    effectiveStartAt?: Date | string | null;
    effectiveEndAt?: Date | string | null;
    extendedEndAt?: Date | string | null;
    settings?: { evaluation?: { evaluationTimerMinutes?: number | null } | null } | null;
}

/** `effectiveEndAt` do resumo = o fim que vale hoje (o prorrogado, quando posterior ao previsto). */
export const buildEventSummary = (event: DetailEventSource) => ({
    id: String(event.id),
    name: event.name,
    slug: event.slug ?? null,
    status: event.status ?? null,
    imageUrl: event.image?.url ?? null,
    startsAt: toIso(event.effectiveStartAt),
    endsAt: toIso(event.effectiveEndAt),
    effectiveEndAt: latestIso(event.effectiveEndAt, event.extendedEndAt),
    // "Tempo por avaliação" (null = cronômetro desligado).
    evaluationTimerMinutes: event.settings?.evaluation?.evaluationTimerMinutes ?? null,
});

/** Integrante do grupo SEM e-mail/RA — a projeção do Mongo já nem os traz; aqui só normaliza. */
export const buildTeamMembers = (
    members: { id?: unknown; _id?: unknown; name?: string; avatar?: string | null; isLeader?: boolean }[] | null | undefined,
) =>
    (members ?? []).map((member) => ({
        id: String(member.id ?? member._id ?? ""),
        name: member.name ?? "",
        avatar: member.avatar ?? null,
        isLeader: member.isLeader === true,
    }));

export interface DetailSessionSource {
    id?: unknown;
    _id?: unknown;
    eventId?: unknown;
    slotId?: string | null;
    startsAt: Date | string;
    endsAt: Date | string;
    timezone?: string | null;
    title?: string | null;
    description?: string | null;
    location?: string | null;
    isVirtual?: boolean | null;
}

/** Ocorrência no formato que o front já usa (`Occurrence`) a partir da sessão designada ao vínculo. */
export const buildOccurrence = (session: DetailSessionSource | null | undefined) =>
    session
        ? {
              id: String(session.id ?? session._id ?? ""),
              eventId: session.eventId ? String(session.eventId) : undefined,
              slotId: session.slotId ?? null,
              startsAt: toIso(session.startsAt) as string,
              endsAt: toIso(session.endsAt) as string,
              timezone: session.timezone ?? null,
              meta: {
                  title: session.title ?? undefined,
                  description: session.description ?? undefined,
                  location: session.location ?? undefined,
                  isVirtual: session.isVirtual ?? undefined,
              },
              status: "scheduled" as const,
          }
        : null;

/** Disponibilidade derivada da janela da sessão — informativa; quem bloqueia é `resolveEvaluationEditBlock`. */
export const buildAvailabilityView = (
    session: { restricted: boolean; window: SessionWindow | null },
    now: Date = new Date(),
) => {
    const availability = evaluateAvailability(session.restricted, session.window, now);
    return {
        open: availability.open,
        reason: availability.reason,
        sessionStartsAt: toIso(session.window?.startsAt),
        sessionEndsAt: toIso(session.window?.endsAt),
    };
};

/** Só o que a tela de avaliar lê do formulário — sem colaboradores, dono, token de visualização nem trilha de auditoria. */
export const buildEvaluationFormView = (form: Record<string, any>) => ({
    id: String(form.id ?? form._id),
    title: form.title,
    description: form.description ?? null,
    type: form.type,
    status: form.status,
    // Revisão vigente: o autosave/envio a devolve e o servidor recusa (409) se o form foi revisado depois.
    revision: form.revision ?? 0,
    isPublished: form.isPublished === true,
    eventId: form.eventId ? String(form.eventId) : null,
    header: form.header ?? null,
    theme: form.theme ?? null,
    settings: form.settings ?? null,
    scoring: form.scoring ?? null,
    sections: form.sections ?? [],
    formSnapshotUrl: form.formSnapshotUrl ?? null,
});

export interface DetailGradedEvaluator {
    userId: unknown;
    name: string;
    avatarUrl?: string | null;
    role?: string;
    scheduledAt?: Date | string | null;
    consolidationWeight?: number | null;
}

export interface DetailAssignmentSource {
    id?: unknown;
    _id?: unknown;
    formId: unknown;
    projectId: unknown;
    eventId: unknown;
    accessMode?: string;
    restrictedToSessionPeriod?: boolean;
    relativeWeight?: number | null;
    gradedEvaluators?: DetailGradedEvaluator[];
    createdAt?: Date | string;
    updatedAt?: Date | string;
}

/**
 * Vínculo + avaliadores visíveis para quem pede: quem gerencia vê todos (com `consolidationWeight` e `relativeWeight`);
 * o avaliador vê só a PRÓPRIA entrada, sem pesos. `hasCompleted` = tem avaliação enviada e não descartada no vínculo.
 */
export const buildAssignmentView = (
    assignment: DetailAssignmentSource,
    opts: { viewerId: string; canManage: boolean },
    assignmentEvaluations: { evaluatorId: unknown; status: string; discarded?: boolean | null }[],
) => {
    const visible = (assignment.gradedEvaluators ?? []).filter((evaluator) => opts.canManage || String(evaluator.userId) === opts.viewerId);
    const assignedEvaluators = visible.map((evaluator) => ({
        userId: String(evaluator.userId),
        name: evaluator.name,
        ...(evaluator.avatarUrl ? { avatarUrl: evaluator.avatarUrl } : {}),
        role: evaluator.role,
        scheduledAt: toIso(evaluator.scheduledAt),
        ...(opts.canManage ? { consolidationWeight: evaluator.consolidationWeight ?? null } : {}),
        hasCompleted: assignmentEvaluations.some(
            (row) => String(row.evaluatorId) === String(evaluator.userId) && row.status === "completed" && !row.discarded,
        ),
    }));
    return {
        formAssignment: {
            id: String(assignment.id ?? assignment._id),
            formId: String(assignment.formId),
            projectId: String(assignment.projectId),
            eventId: String(assignment.eventId),
            accessMode: assignment.accessMode ?? "restricted",
            restrictedToSessionPeriod: assignment.restrictedToSessionPeriod ?? true,
            relativeWeight: opts.canManage ? (assignment.relativeWeight ?? null) : null,
            gradedEvaluators: assignedEvaluators.map(({ hasCompleted: _done, ...evaluator }) => evaluator),
            createdAt: toIso(assignment.createdAt),
            updatedAt: toIso(assignment.updatedAt),
        },
        assignedEvaluators,
    };
};
