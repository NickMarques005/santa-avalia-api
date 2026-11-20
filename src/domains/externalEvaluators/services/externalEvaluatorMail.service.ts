import { EvaluationModel } from "@domains/evaluations/models/evaluation.model";
import { AcademicEventModel } from "@domains/events/models/event.model";
import { PresentationModel } from "@domains/presentations/models/presentation.model";
import { PresentationProjectModel } from "@domains/presentations/models/presentation-project.model";
import { ProjectModel } from "@domains/projects/models/project.model";
import { FormModel } from "@domains/forms/models/form.model";
import { formatAnswer } from "@domains/reports/blocks/shared/answerFormat.helper";
import { mailTemplates } from "@resources/mail/mailTemplates/mailTemplates";
import { addTransactionalEmailJob } from "@resources/queues/workers/mail/transactionalEmail/transactionalEmail.job";
import type { IEvaluationAnswer } from "@app-types/models/evaluation.model.types";

/**
 * Avisos por e-mail ao avaliador externo (sem conta, sem notificação in-app): cópia da avaliação enviada e reabertura.
 * Best-effort — nunca derruba o envio/reabertura que os disparou.
 */

type FormQuestionLike = { type?: string; id?: string; question?: string; questionType?: string };

const loadNoticeContext = async (evaluationId: string) => {
    const evaluation = await EvaluationModel.findById(evaluationId).lean().exec();
    if (!evaluation?.external?.email) return null;

    const isEvent = evaluation.contextType === "event";
    const [context, project, form] = await Promise.all([
        isEvent
            ? AcademicEventModel.findById(evaluation.eventId).select("name").lean().exec()
            : PresentationModel.findById(evaluation.presentationId).select("name").lean().exec(),
        isEvent
            ? ProjectModel.findById(evaluation.projectId).select("name").lean().exec()
            : PresentationProjectModel.findById(evaluation.projectId).select("name").lean().exec(),
        FormModel.findById(evaluation.formId).select("title sections").lean().exec(),
    ]);
    return {
        evaluation,
        external: evaluation.external,
        contextName: (context as { name?: string } | null)?.name ?? "",
        projectName: (project as { name?: string } | null)?.name ?? "",
        formTitle: (form as { title?: string } | null)?.title ?? "Formulário",
        sections: ((form as { sections?: { content?: FormQuestionLike[] }[] } | null)?.sections ?? []),
    };
};

const enqueue = (email: string, mail: { subject: string; html: string }) =>
    addTransactionalEmailJob({ type: "prebuilt", payload: { email, ...mail } }).catch(() => undefined);

/** Perguntas na ordem do form, só as respondidas (o caminho condicional já filtrou no envio). */
export const buildAnswerItems = (sections: { content?: FormQuestionLike[] }[], answers: IEvaluationAnswer[]) => {
    const byQuestion = new Map(answers.map((answer) => [answer.questionId, answer]));
    return sections.flatMap((section) =>
        (section.content ?? []).flatMap((item) => {
            const answer = item.type === "question" && item.id ? byQuestion.get(item.id) : undefined;
            if (!answer) return [];
            return [{ question: item.question ?? "Pergunta", answer: formatAnswer(item as never, answer.answer) }];
        }),
    );
};

export const sendExternalEvaluationCopy = async (evaluationId: string) => {
    try {
        const ctx = await loadNoticeContext(evaluationId);
        if (!ctx?.external) return;
        const { evaluation } = ctx;
        const grade = typeof evaluation.finalGrade === "number" ? evaluation.finalGrade.toLocaleString("pt-BR", { maximumFractionDigits: 2 }) : null;
        await enqueue(
            ctx.external.email,
            mailTemplates.externalEvaluationCopy({
                name: ctx.external.name,
                contextName: ctx.contextName,
                projectName: ctx.projectName,
                formTitle: ctx.formTitle,
                submittedAt: (evaluation.submittedAt ?? new Date()).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }),
                finalGrade: grade,
                items: buildAnswerItems(ctx.sections, evaluation.answers ?? []),
                generalFeedback: evaluation.generalFeedback?.trim() || null,
            }),
        );
    } catch (err) {
        console.error("(sendExternalEvaluationCopy) Falha ao enviar a cópia:", err);
    }
};

export const notifyExternalEvaluationReopened = async (evaluationId: string, reason: string | null) => {
    try {
        const ctx = await loadNoticeContext(evaluationId);
        if (!ctx?.external) return;
        await enqueue(
            ctx.external.email,
            mailTemplates.externalEvaluationReopened({
                name: ctx.external.name,
                contextName: ctx.contextName,
                projectName: ctx.projectName,
                formTitle: ctx.formTitle,
                reason,
            }),
        );
    } catch (err) {
        console.error("(notifyExternalEvaluationReopened) Falha ao enviar o aviso:", err);
    }
};
