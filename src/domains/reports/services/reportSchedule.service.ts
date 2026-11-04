import { Types } from "mongoose";
import { CreateReportScheduleInput, UpdateReportScheduleInput } from "../dtos/reportSchedule.dto";
import * as reportScheduleRepo from "../repositories/reportSchedule.repository";
import { UserModel } from "@domains/users/models/user.model";
import { getEventWithMembers } from "@domains/events/helpers/loadEventWithMembers.helper";
import { checkEventPermission } from "@domains/events/helpers/checkEventPermission.helper";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { ForbiddenError, NotFoundError } from "@utils/errors";
import { IReportSchedule, IReportScheduleConfig, ScheduleFrequency } from "@app-types/models/reportSchedule.model.types";
import { generateReportService } from "./generateReport.service";
import { GenerateReportInput } from "../dtos/generateReport.dto";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import { ReportScheduleItem } from "@app-types/features/report/report.types";
import { plainBlockParams } from "../helpers/plainBlockParams.helper";
import { claimReportLogo, releaseReportLogo } from "../helpers/reportLogoAssets.helper";

/**
 * `reportConfig.blockParams` é `{type: Map, of: Number}` — num Document
 * hidratado (`.create()`/`findByIdAndUpdate(...,{new:true})`, nunca
 * `.lean()`), `Document#toObject()` só achata `Map` -> objeto plano com
 * `flattenMaps: true` explícito (é o default de `toJSON()`, não de
 * `toObject()`). Sem isso, `formatEntityId` (que chama `.toObject()` sem
 * opções) via `Object.keys`/spread numa instância `Map` real sempre zera
 * pra `{}` — `Map` não tem propriedades próprias enumeráveis. `.lean()`
 * (list) nunca sofre disso: nunca passa pela hidratação/wrapping em `Map`.
 */
const fmt = (doc: unknown): ReportScheduleItem => {
    const plain = doc && typeof (doc as any).toObject === "function" ? (doc as any).toObject({ flattenMaps: true }) : doc;
    return formatEntityId(plain, { removeV: true, dateToIso: true, deep: true }) as ReportScheduleItem;
};

/** `IReportScheduleConfig` (ids ObjectId) -> `GenerateReportInput` (ids string) — usado sempre que uma schedule dispara uma geração. */
export const buildGenerateReportInputFromConfig = (reportConfig: IReportScheduleConfig): GenerateReportInput => ({
    type: reportConfig.type,
    format: reportConfig.format,
    title: reportConfig.title,
    filters: {
        eventId: reportConfig.filters.eventId ? String(reportConfig.filters.eventId) : undefined,
        projectId: reportConfig.filters.projectId ? String(reportConfig.filters.projectId) : undefined,
        evaluationId: reportConfig.filters.evaluationId ? String(reportConfig.filters.evaluationId) : undefined,
        disciplineId: reportConfig.filters.disciplineId ? String(reportConfig.filters.disciplineId) : undefined,
    },
    blocks: reportConfig.blocks ? Array.from(reportConfig.blocks) : undefined,
    blockParams: plainBlockParams(reportConfig.blockParams),
    groupBy: reportConfig.groupBy,
    appearance: reportConfig.appearance,
    persist: true,
});

/** RDN §9 — `on_event_complete` não usa nextRunAt/cron, é disparado pela transição do evento. */
export const computeNextRunAt = (
    schedule: { frequency: ScheduleFrequency; scheduledAt?: Date | null; weekday?: number | null; hour?: number | null },
    from: Date = new Date(),
): Date | null => {
    switch (schedule.frequency) {
        case "once":
            return schedule.scheduledAt ?? null;
        case "daily": {
            const next = new Date(from);
            next.setUTCHours(schedule.hour ?? 0, 0, 0, 0);
            if (next <= from) next.setUTCDate(next.getUTCDate() + 1);
            return next;
        }
        case "weekly": {
            const next = new Date(from);
            next.setUTCHours(schedule.hour ?? 0, 0, 0, 0);
            const targetDay = schedule.weekday ?? 0;
            let diff = (targetDay - next.getUTCDay() + 7) % 7;
            if (diff === 0 && next <= from) diff = 7;
            next.setUTCDate(next.getUTCDate() + diff);
            return next;
        }
        case "on_event_complete":
            return null;
    }
};

const assertCanManageReports = async (eventId: string, requesterUid: string) => {
    const requester = await UserModel.findOne({ uid: requesterUid }).select("role").lean().exec();
    if ((requester as any)?.role === "administrador") return;

    const event = await getEventWithMembers(eventId);
    if (!event) throw new NotFoundError("Evento não encontrado.");
    if (!checkEventPermission(event, requesterUid, "canGenerateReports")) {
        throw new ForbiddenError("Sem permissão para agendar relatórios neste evento.", "INSUFFICIENT_EVENT_PERMISSION");
    }
};

export const createReportScheduleService = async (input: CreateReportScheduleInput, requesterUid: string) => {
    const eventId = input.eventId ?? input.reportConfig.filters.eventId;
    if (!eventId) throw new ForbiddenError("Não foi possível determinar o evento do agendamento.");
    await assertCanManageReports(eventId, requesterUid);

    const createdBy = await resolveUserObjectId(requesterUid);
    const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : null;
    const nextRunAt = computeNextRunAt({ frequency: input.frequency, scheduledAt, weekday: input.weekday, hour: input.hour });

    // O agendamento é dono da logo enquanto existir — cada relatório que ele gerar conta a sua própria referência.
    const appearance = await claimReportLogo(input.reportConfig.appearance);

    const payload: Partial<IReportSchedule> & { createdBy?: Types.ObjectId | null } = {
        reportConfig: {
            type: input.reportConfig.type,
            format: input.reportConfig.format,
            title: input.reportConfig.title,
            filters: {
                eventId: input.reportConfig.filters.eventId ? new Types.ObjectId(input.reportConfig.filters.eventId) : undefined,
                projectId: input.reportConfig.filters.projectId ? new Types.ObjectId(input.reportConfig.filters.projectId) : undefined,
                evaluationId: input.reportConfig.filters.evaluationId
                    ? new Types.ObjectId(input.reportConfig.filters.evaluationId)
                    : undefined,
                disciplineId: input.reportConfig.filters.disciplineId
                    ? new Types.ObjectId(input.reportConfig.filters.disciplineId)
                    : undefined,
            } as any,
            blocks: input.reportConfig.blocks,
            blockParams: input.reportConfig.blockParams,
            groupBy: input.reportConfig.groupBy ?? null,
            appearance: appearance ?? undefined,
        },
        frequency: input.frequency,
        scheduledAt,
        weekday: input.weekday ?? null,
        hour: input.hour ?? null,
        eventId: new Types.ObjectId(eventId),
        enabled: input.enabled,
        nextRunAt,
        createdBy,
    };

    const schedule = await reportScheduleRepo.createReportSchedule(payload);
    return fmt(schedule);
};

export const listMyReportSchedulesService = async (requesterUid: string, eventId?: string): Promise<ReportScheduleItem[]> => {
    const ownerId = await resolveUserObjectId(requesterUid);
    if (!ownerId) return [];
    const schedules = await reportScheduleRepo.findReportSchedulesByOwner(ownerId, eventId);
    return schedules.map(fmt);
};

export const updateReportScheduleService = async (
    id: string,
    input: UpdateReportScheduleInput,
    requesterUid: string,
): Promise<ReportScheduleItem | null> => {
    const schedule = await reportScheduleRepo.findReportScheduleById(id);
    if (!schedule) throw new NotFoundError("Agendamento não encontrado.");
    if (schedule.eventId) await assertCanManageReports(String(schedule.eventId), requesterUid);

    const updates: Partial<IReportSchedule> = {};
    if (input.enabled !== undefined) updates.enabled = input.enabled;
    if (input.scheduledAt !== undefined) updates.scheduledAt = new Date(input.scheduledAt);
    if (input.weekday !== undefined) updates.weekday = input.weekday;
    if (input.hour !== undefined) updates.hour = input.hour;

    if (updates.scheduledAt || updates.weekday !== undefined || updates.hour !== undefined) {
        updates.nextRunAt = computeNextRunAt({
            frequency: schedule.frequency,
            scheduledAt: updates.scheduledAt ?? schedule.scheduledAt,
            weekday: updates.weekday ?? schedule.weekday,
            hour: updates.hour ?? schedule.hour,
        });
    }

    const updated = await reportScheduleRepo.updateReportSchedule(id, updates);
    return updated ? fmt(updated) : null;
};

export const deleteReportScheduleService = async (id: string, requesterUid: string) => {
    const schedule = await reportScheduleRepo.findReportScheduleById(id);
    if (!schedule) throw new NotFoundError("Agendamento não encontrado.");
    if (schedule.eventId) await assertCanManageReports(String(schedule.eventId), requesterUid);
    const deleted = await reportScheduleRepo.deleteReportSchedule(id);
    await releaseReportLogo(schedule.reportConfig?.appearance);
    return deleted;
};

/**
 * Chamado por `eventScheduleLifecycleProcessor` (job `event-end`) DEPOIS da
 * transição in_progress -> completed já ter sido persistida — nunca em
 * paralelo (RDN §9). Dispara as `ReportSchedule` com frequency
 * "on_event_complete" cadastradas pelo organizador para aquele evento. Não
 * inclui geração automática de um relatório default sem schedule
 * configurado — isso é uma decisão de produto separada (provisionar
 * schedule default ao publicar o evento?), fora do escopo desta passada.
 */
export const triggerOnEventCompleteSchedulesService = async (eventId: string): Promise<void> => {
    const schedules = await reportScheduleRepo.findOnEventCompleteSchedules(eventId);

    for (const schedule of schedules) {
        try {
            const owner = schedule.createdBy ? await UserModel.findById(schedule.createdBy).select("uid").lean().exec() : null;
            if (!owner?.uid) continue;

            const input = buildGenerateReportInputFromConfig(schedule.reportConfig);
            await generateReportService({ input, requesterUid: owner.uid, origin: "scheduled", scheduleId: String(schedule._id) });
            await reportScheduleRepo.updateReportSchedule(String(schedule._id), { lastRunAt: new Date() });
        } catch (err) {
            console.error(`(reports) Falha ao disparar schedule on_event_complete ${schedule._id}:`, err);
        }
    }
};
