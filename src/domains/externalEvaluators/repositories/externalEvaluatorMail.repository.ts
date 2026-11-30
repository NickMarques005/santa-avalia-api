// Consultas usadas por externalEvaluatorMail.service (extraídas do service: só acesso a dados, sem regra).
import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { AcademicEventModel } from "@domains/events/models/event.model";
import type { Types } from "mongoose";
import { PresentationModel } from "@domains/presentations/models/presentation.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import { PresentationProjectModel } from "@domains/presentations/models/presentationProject.model";
import { FormModel } from "@domains/forms/models/form.model";

export const findEvaluationForNoticeContext = (evaluationId: string) =>
    EvaluationModel.findById(evaluationId).lean().exec();

export const findEventForNoticeContext = (eventId: Types.ObjectId | null | undefined) =>
    AcademicEventModel.findById(eventId).select("name").lean().exec();

export const findPresentationForNoticeContext = (presentationId: Types.ObjectId | null | undefined) =>
    PresentationModel.findById(presentationId).select("name").lean().exec();

export const findProjectForNoticeContext = (projectId: Types.ObjectId) =>
    ProjectModel.findById(projectId).select("name").lean().exec();

export const findPresentationProjectForNoticeContext = (projectId: Types.ObjectId) =>
    PresentationProjectModel.findById(projectId).select("name").lean().exec();

export const findFormForNoticeContext = (formId: Types.ObjectId) =>
    FormModel.findById(formId).select("title sections").lean().exec();
