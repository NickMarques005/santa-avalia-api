// Consultas usadas por evaluationNotifications.service (extraídas do service: só acesso a dados, sem regra).
import { ProjectModel } from "@domains/projects/models/project.model";
import { FormModel } from "@domains/forms/models/form.model";

export const findProjectForLabels = (projectId: string) =>
    ProjectModel.findById(projectId).select("name").lean();

export const findFormForLabels = (formId: string) =>
    FormModel.findById(formId).select("title").lean();
