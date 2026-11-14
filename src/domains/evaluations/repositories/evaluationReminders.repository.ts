import { Types } from "mongoose";
import { EvaluationModel } from "../models/evaluation.model";
import { MEMBER_EVALUATIONS_FILTER } from "../utils/evaluatorIdentity.helper";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { EventSessionModel } from "@domains/eventSessions/models/eventSession.model";
import { ProjectSessionAssignmentModel } from "@domains/eventSessions/models/projectSessionAssignment.model";
import { FormAssignmentModel } from "@domains/formAssignments/models/formAssignment.model";
import type { EventSettings } from "@app-types/features/event/event.settings.types";

/**
 * Consultas dos avisos de avaliação ao avaliador (Fase 4a-7). Arquivo próprio porque são varreduras do loop de
 * manutenção, não CRUD de avaliação. Toda "reivindicação" é um `updateMany` que só casa avaliações SEM o marcador
 * (ou com ele vencido): quem grava o marcador é quem envia — duas instâncias da API nunca duplicam o aviso.
 */

const oid = (id: string) => new Types.ObjectId(id);

export interface LiveEventRow {
    id: string;
    name: string;
    settings?: EventSettings;
}

/** Eventos em andamento (publicados, vivos, não arquivados) — o único estado em que há avaliação a lembrar/liberar. */
export const findLiveEvents = async (): Promise<LiveEventRow[]> => {
    const events = await AcademicEventModel.find({ status: "in_progress", isDeleted: { $ne: true }, isArchived: { $ne: true } })
        .select("name settings.notifications")
        .lean()
        .exec();
    return events.map((event) => ({
        id: String(event._id),
        name: (event as { name?: string }).name ?? "",
        settings: (event as { settings?: EventSettings }).settings,
    }));
};

export interface ActiveSessionRow {
    id: string;
    eventId: string;
    title: string | null;
}

/** Sessões desses eventos que estão ACONTECENDO agora (início ≤ agora < fim). */
export const findActiveSessions = async (eventIds: string[], now: Date): Promise<ActiveSessionRow[]> => {
    if (eventIds.length === 0) return [];
    const sessions = await EventSessionModel.find({
        eventId: { $in: eventIds.map(oid) },
        startsAt: { $lte: now },
        endsAt: { $gt: now },
        orphaned: { $ne: true },
    })
        .select("eventId title")
        .lean()
        .exec();
    return sessions.map((session) => ({
        id: String(session._id),
        eventId: String(session.eventId),
        title: (session as { title?: string | null }).title ?? null,
    }));
};

export interface SessionAssignmentRow {
    sessionId: string;
    formAssignmentId: string;
}

export const findSessionAssignments = async (sessionIds: string[]): Promise<SessionAssignmentRow[]> => {
    if (sessionIds.length === 0) return [];
    const rows = await ProjectSessionAssignmentModel.find({ eventSessionId: { $in: sessionIds.map(oid) } })
        .select("eventSessionId formAssignmentId")
        .lean()
        .exec();
    return rows.map((row) => ({ sessionId: String(row.eventSessionId), formAssignmentId: String(row.formAssignmentId) }));
};

/** Só os vínculos RESTRITOS ao período da sessão — sem restrição a janela é só informativa e nada "abre". */
export const findRestrictedAssignmentIds = async (assignmentIds: string[]): Promise<Set<string>> => {
    if (assignmentIds.length === 0) return new Set();
    const rows = await FormAssignmentModel.find({ _id: { $in: assignmentIds.map(oid) }, restrictedToSessionPeriod: true })
        .select("_id")
        .lean()
        .exec();
    return new Set(rows.map((row) => String(row._id)));
};

export interface UnnotifiedEvaluationRow {
    evaluationId: string;
    evaluatorId: string;
    eventId: string;
    formAssignmentId: string;
}

/**
 * Avaliações que acabaram de "abrir": ainda `scheduled` (o status persistido só muda no 1º autosave), não descartadas
 * e sem o marcador do aviso. Quem foi criada já `available` não entra — esse caso é o #9 (evento começou).
 */
export const findScheduledAwaitingNotice = async (assignmentIds: string[]): Promise<UnnotifiedEvaluationRow[]> => {
    if (assignmentIds.length === 0) return [];
    const rows = await EvaluationModel.find({
        formAssignmentId: { $in: assignmentIds.map(oid) },
        status: "scheduled",
        discarded: { $ne: true },
        availableNotifiedAt: null,
    })
        .select("evaluatorId eventId formAssignmentId")
        .lean()
        .exec();
    return rows.map((row) => ({
        evaluationId: String(row._id),
        evaluatorId: String(row.evaluatorId),
        eventId: String(row.eventId),
        formAssignmentId: String(row.formAssignmentId),
    }));
};

/** Reivindica o aviso #15: só grava (e conta) o que ainda estava sem marcador e `scheduled`. */
export const claimAvailableNotice = async (evaluationIds: string[], now: Date): Promise<number> => {
    if (evaluationIds.length === 0) return 0;
    const result = await EvaluationModel.updateMany(
        { _id: { $in: evaluationIds.map(oid) }, status: "scheduled", availableNotifiedAt: null },
        { $set: { availableNotifiedAt: now } },
    ).exec();
    return result.modifiedCount;
};

/** Enfileirar falhou: devolve o claim (só o NOSSO, `availableNotifiedAt === now`) e o varredor tenta de novo no próximo tick. */
export const releaseAvailableNotice = async (evaluationIds: string[], now: Date): Promise<void> => {
    if (evaluationIds.length === 0) return;
    await EvaluationModel.updateMany({ _id: { $in: evaluationIds.map(oid) }, availableNotifiedAt: now }, { $set: { availableNotifiedAt: null } }).exec();
};

/**
 * Avaliação ABERTA para o lembrete #16: `available`/`in_progress` gravados OU `scheduled` que já abriu (o varredor #15
 * marcou `availableNotifiedAt` — o status gravado só muda no 1º autosave). Cobre também as atrasadas, até o evento acabar.
 */
const OPEN_FOR_REMINDER = {
    $or: [{ status: { $in: ["available", "in_progress"] } }, { status: "scheduled", availableNotifiedAt: { $ne: null } }],
};

export interface PendingReminderGroup {
    eventId: string;
    evaluatorId: string;
    evaluationIds: string[];
}

/**
 * Grupos (evento × avaliador) com avaliação ABERTA (`available`/`in_progress`, não descartada) criada até
 * `createdBefore` e SEM lembrete nas últimas 24 h — `lastReminderAt` é o MAIOR marcador do grupo, então uma avaliação
 * nova (sem marcador) num grupo já lembrado hoje não gera um 2º lembrete no dia.
 */
export const findPendingReminderGroups = async (
    eventIds: string[],
    cutoffs: { createdBefore: Date; remindedBefore: Date },
    limit: number,
): Promise<PendingReminderGroup[]> => {
    if (eventIds.length === 0) return [];
    const rows = await EvaluationModel.aggregate<{ _id: { eventId: Types.ObjectId; evaluatorId: Types.ObjectId }; ids: Types.ObjectId[] }>([
        {
            $match: {
                eventId: { $in: eventIds.map(oid) },
                ...OPEN_FOR_REMINDER,
                discarded: { $ne: true },
                // Externo (sem conta) não recebe lembrete in-app.
                ...MEMBER_EVALUATIONS_FILTER,
                createdAt: { $lte: cutoffs.createdBefore },
            },
        },
        {
            $group: {
                _id: { eventId: "$eventId", evaluatorId: "$evaluatorId" },
                ids: { $push: "$_id" },
                lastReminderAt: { $max: "$pendingReminderSentAt" },
            },
        },
        { $match: { $or: [{ lastReminderAt: null }, { lastReminderAt: { $lte: cutoffs.remindedBefore } }] } },
        { $limit: limit },
    ]);
    return rows.map((row) => ({
        eventId: String(row._id.eventId),
        evaluatorId: String(row._id.evaluatorId),
        evaluationIds: row.ids.map(String),
    }));
};

/** Reivindica o lembrete #16 do grupo: só casa avaliações ainda sem marcador recente — quem grava é quem envia. */
export const claimPendingReminder = async (evaluationIds: string[], now: Date, remindedBefore: Date): Promise<number> => {
    if (evaluationIds.length === 0) return 0;
    const result = await EvaluationModel.updateMany(
        {
            _id: { $in: evaluationIds.map(oid) },
            $and: [OPEN_FOR_REMINDER, { $or: [{ pendingReminderSentAt: null }, { pendingReminderSentAt: { $lte: remindedBefore } }] }],
        },
        { $set: { pendingReminderSentAt: now } },
    ).exec();
    return result.modifiedCount;
};

export const releasePendingReminder = async (evaluationIds: string[], now: Date): Promise<void> => {
    if (evaluationIds.length === 0) return;
    await EvaluationModel.updateMany({ _id: { $in: evaluationIds.map(oid) }, pendingReminderSentAt: now }, { $set: { pendingReminderSentAt: null } }).exec();
};
