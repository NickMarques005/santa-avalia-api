// Consultas usadas por eventResourceOverview.service (extraídas do service: só acesso a dados, sem regra).
import { ProjectModel } from "@domains/projects/models/project.model";
import { DisciplineModel } from "@domains/disciplines/models/discipline.model";
import { FormModel } from "@domains/forms/models/form.model";
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { ReportModel } from "@domains/reports/models/report.model";

export const countProjectsForResourceOverviewSummary = (baseFilter: { eventId: string; isDeleted: boolean; }) =>
    ProjectModel.countDocuments(baseFilter);

export const countDisciplinesForResourceOverviewSummary = (baseFilter: { eventId: string; isDeleted: boolean; }) =>
    DisciplineModel.countDocuments(baseFilter);

export const countFormsForResourceOverviewSummary = (baseFilter: { eventId: string; isDeleted: boolean; }) =>
    FormModel.countDocuments(baseFilter);

export const countProjectsForResourceOverviewSummary2 = (baseFilter: { eventId: string; isDeleted: boolean; }, cutoff: Date) =>
    ProjectModel.countDocuments({ ...baseFilter, updatedAt: { $gte: cutoff } });

export const countDisciplinesForResourceOverviewSummary2 = (baseFilter: { eventId: string; isDeleted: boolean; }, cutoff: Date) =>
    DisciplineModel.countDocuments({ ...baseFilter, updatedAt: { $gte: cutoff } });

export const countFormsForResourceOverviewSummary2 = (baseFilter: { eventId: string; isDeleted: boolean; }, cutoff: Date) =>
    FormModel.countDocuments({ ...baseFilter, updatedAt: { $gte: cutoff } });

export const countEvaluationsForResourceOverviewSummary = (evaluationFilter: { eventId: string; }) =>
    EvaluationModel.countDocuments(evaluationFilter);

export const countEvaluationsForResourceOverviewSummary2 = (evaluationFilter: { eventId: string; }, cutoff: Date) =>
    EvaluationModel.countDocuments({ ...evaluationFilter, updatedAt: { $gte: cutoff } });

export const countReportsForResourceOverviewSummary = (reportFilter: { eventId: string; status: string; isDeleted: { $ne: boolean; }; }) =>
    ReportModel.countDocuments(reportFilter);

export const countReportsForResourceOverviewSummary2 = (reportFilter: { eventId: string; status: string; isDeleted: { $ne: boolean; }; }, cutoff: Date) =>
    ReportModel.countDocuments({ ...reportFilter, createdAt: { $gte: cutoff } });
