export const DASHBOARD_PERIODS = ["last24h", "last7days", "last30days", "semester", "year"] as const;
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];

export type BucketUnit = "hour" | "day" | "month";

export interface DashboardRange {
    from: Date;
    to: Date;
    unit: BucketUnit;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Janela de cada período, em UTC, alinhada ao início do bucket — os mesmos buckets que o front monta
 * (`groupSubmissionsByPeriod`): 24 horas, 7/30 dias, 6 meses, ano corrente (jan–dez).
 */
export const resolveDashboardRange = (period: DashboardPeriod, now: Date): DashboardRange => {
    const hour = new Date(now);
    hour.setUTCMinutes(0, 0, 0);
    const day = new Date(now);
    day.setUTCHours(0, 0, 0, 0);

    switch (period) {
        case "last24h":
            return { from: new Date(hour.getTime() - 23 * HOUR_MS), to: now, unit: "hour" };
        case "last7days":
            return { from: new Date(day.getTime() - 6 * DAY_MS), to: now, unit: "day" };
        case "last30days":
            return { from: new Date(day.getTime() - 29 * DAY_MS), to: now, unit: "day" };
        case "semester":
            return { from: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1)), to: now, unit: "month" };
        case "year":
            return { from: new Date(Date.UTC(now.getUTCFullYear(), 0, 1)), to: now, unit: "month" };
    }
};

// ─── Eventos que precisam de atenção ─────────────────────────────────────────

/** Em ordem de urgência: o primeiro que casar é o alerta do evento. */
export const ATTENTION_TYPES = [
    "late_start",
    "ending_soon",
    "low_progress",
    "overdue_evaluations",
    "results_pending",
] as const;
export type AttentionType = (typeof ATTENTION_TYPES)[number];

/** Folga antes de dizer que o evento "atrasou para iniciar" (o agendador pode levar alguns minutos). */
export const LATE_START_GRACE_MS = 15 * 60 * 1000;
export const ENDING_SOON_WINDOW_MS = 48 * HOUR_MS;
/** Pontos percentuais abaixo do esperado pelo tempo decorrido. */
export const LOW_PROGRESS_GAP_PCT = 25;
export const RESULTS_PENDING_AFTER_MS = 7 * DAY_MS;

export interface AttentionInput {
    status: string;
    isPublished: boolean;
    startAt: Date | null;
    endAt: Date | null;
    /** Quando o evento terminou de fato (encerrado); cai no fim previsto se não houver. */
    closedAt: Date | null;
    resultsPublishedAt: Date | null;
    progress: { completed: number; total: number };
    overdueCount: number;
}

export const classifyEventAttention = (input: AttentionInput, now: Date): AttentionType | null => {
    const t = now.getTime();
    const { status, startAt, endAt, progress } = input;

    if (status === "upcoming" && input.isPublished && startAt && startAt.getTime() + LATE_START_GRACE_MS < t) {
        return "late_start";
    }

    if (status === "in_progress") {
        const unfinished = progress.total > 0 && progress.completed < progress.total;
        if (unfinished && endAt && endAt.getTime() > t && endAt.getTime() - t <= ENDING_SOON_WINDOW_MS) {
            return "ending_soon";
        }
        if (progress.total > 0 && startAt && endAt && endAt.getTime() > startAt.getTime()) {
            const elapsed = Math.min(1, Math.max(0, (t - startAt.getTime()) / (endAt.getTime() - startAt.getTime())));
            const done = progress.completed / progress.total;
            if ((elapsed - done) * 100 > LOW_PROGRESS_GAP_PCT) return "low_progress";
        }
        if (input.overdueCount > 0) return "overdue_evaluations";
        return null;
    }

    if ((status === "closed" || status === "completed") && !input.resultsPublishedAt) {
        const closedAt = input.closedAt ?? endAt;
        if (closedAt && t - closedAt.getTime() > RESULTS_PENDING_AFTER_MS) return "results_pending";
    }

    return null;
};

/** Mais urgente primeiro; empate pelo fim mais próximo. */
export const compareAttention = (
    a: { alertType: AttentionType; endAt: Date | null },
    b: { alertType: AttentionType; endAt: Date | null },
) =>
    ATTENTION_TYPES.indexOf(a.alertType) - ATTENTION_TYPES.indexOf(b.alertType) ||
    (a.endAt?.getTime() ?? Infinity) - (b.endAt?.getTime() ?? Infinity);

// ─── Projetos pendentes ──────────────────────────────────────────────────────

const NOT_STARTED = new Set(["scheduled", "available"]);

/**
 * `rows` = avaliações (não descartadas) por projeto × status. Projeto pendente = tem avaliações e nenhuma iniciada.
 * Projeto sem nenhuma avaliação não entra na conta (não há o que avaliar ainda).
 */
export const countPendingProjects = (rows: { projectId: string; status: string; count: number }[]) => {
    const started = new Map<string, boolean>();
    for (const row of rows) {
        if (row.count <= 0) continue;
        started.set(row.projectId, (started.get(row.projectId) ?? false) || !NOT_STARTED.has(row.status));
    }
    const values = [...started.values()];
    return { evaluated: values.filter(Boolean).length, pending: values.filter((s) => !s).length };
};

export const percent = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);
