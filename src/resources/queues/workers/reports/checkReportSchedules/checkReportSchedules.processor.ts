import { Job } from "bullmq";
import * as reportScheduleRepo from "@domains/reports/repositories/reportSchedule.repository";
import { computeNextRunAt, buildGenerateReportInputFromConfig } from "@domains/reports/services/reportSchedule.service";
import { generateReportService } from "@domains/reports/services/generateReport.service";
import { UserModel } from "@domains/users/models/user.model";

/**
 * `check-report-schedules` (RDN §9) — busca schedules com `nextRunAt <=
 * now` e `enabled: true`, enfileira `generate-report` (origin: scheduled,
 * persist sempre true) pra cada uma, recalcula `nextRunAt`. `on_event_complete`
 * nunca aparece aqui (nextRunAt sempre null pra essa frequency — disparada
 * por `eventScheduleLifecycle.processor.ts` na transição do evento).
 */
export const checkReportSchedulesProcessor = async (_job: Job) => {
    const now = new Date();
    const dueSchedules = await reportScheduleRepo.findDueReportSchedules(now);

    for (const schedule of dueSchedules) {
        try {
            const owner = schedule.createdBy ? await UserModel.findById(schedule.createdBy).select("uid").lean().exec() : null;
            if (!owner?.uid) {
                console.error(`(reports) Schedule ${schedule._id} sem dono resolvível — pulando.`);
                continue;
            }

            const input = buildGenerateReportInputFromConfig(schedule.reportConfig);

            await generateReportService({
                input,
                requesterUid: owner.uid,
                origin: "scheduled",
                scheduleId: String(schedule._id),
            });

            const nextRunAt = schedule.frequency === "once" ? null : computeNextRunAt(schedule, now);
            await reportScheduleRepo.updateReportSchedule(String(schedule._id), {
                lastRunAt: now,
                nextRunAt,
                enabled: schedule.frequency === "once" ? false : schedule.enabled,
            });
        } catch (err) {
            console.error(`(reports) Falha ao processar schedule ${schedule._id}:`, err);
        }
    }
};
