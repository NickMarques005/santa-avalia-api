import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "@utils/errors";
import { EvaluationsRepository } from "../repositories/evaluations.repository";
import type { EvaluationModel } from "../models/evaluation.model";
import { stopEventEvaluationTimers } from "./eventEvaluationTimer.service";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { checkMainTaskProgressIfPending } from "@domains/events/services/eventMainTasks.service";
import { emitPresentationChanged } from "@domains/presentations/helpers/presentationSocket.helper";
import { pauseRunningPresentationTimers } from "@domains/presentations/services/presentationTimer.service";
import { Evaluation } from "@app-types/features/evaluation/evaluation.types";
import { EvaluationStatus, IEvaluationAnswer } from "@domains/evaluations/models/evaluation.model.types";
import { findInvalidAnswers, findMissingRequiredQuestions } from "../utils/scoring/scoreCalculator";
import { resolveSubmissionGrade } from "../utils/scoring/submissionGrade.helper";
import { resolveFormFlow, toAnswersByQuestionId } from "../utils/formFlow.helper";
import { isLateStart, isNotStartedStatus } from "../utils/evaluationAvailability.helper";
import { EditAccessInput, resolveEvaluationEditBlock } from "../utils/evaluationEditAccess.helper";
import { assertEvaluatorNotInProjectGroup } from "./evaluatorConflict.service";
import * as formRepo from "@domains/forms/repositories/form.repository";
import * as eventRepo from "@domains/events/repositories/eventCore.repository";
import { loadAvailabilityContext } from "./availabilityContext.service";
import { canRevisePresentationEvaluation, getPresentationEvaluationBlock, getPresentationTurnBlock, loadPresentationEvaluationContext } from "@domains/presentations/helpers/presentationEvaluationAccess.helper";
import { SaveAnswersInput, SubmitAnswersInput, assertAttachmentRefs, assertSameFormRevision, emitEvaluationUpdate, fmt, mergeAnswers, notifyEvaluationChange, pruneUnreferencedAttachments } from "./evaluation.shared";

/**
 * Garante que quem está editando (autosave/submit) é o próprio avaliador designado e que a avaliação pode ser editada
 * agora. A decisão (evento → membro → estado → bloqueio manual → janela da sessão) é a função pura
 * `resolveEvaluationEditBlock` — a mesma que o bundle do detalhe devolve como `edit`, então tela e 409 nunca divergem.
 * `startedLate` = esta edição é o PRIMEIRO toque e acontece depois do fim da sessão (resposta atrasada).
 */
/**
 * `revision`: o chamador grava SÓ por um novo envio (submit) ou acrescenta anexo — na apresentação com "revisar após
 * enviar", a avaliação enviada passa nesses dois casos. Autosave e apagar anexo nunca usam (desistir da revisão não
 * pode mexer no que foi enviado).
 */
export const assertEditable = async (id: string, requesterUid: string, opts: { revision?: boolean } = {}) => {
    const found = await EvaluationsRepository.findEvaluationById(id);
    if (!found) throw new NotFoundError("Avaliação não encontrada.");

    const selfId = await resolveUserObjectId(requesterUid);
    if (!selfId || !found.evaluatorId || String(found.evaluatorId) !== String(selfId)) {
        throw new ForbiddenError("Você não é o avaliador designado desta avaliação.");
    }
    return { found, ...(await assertEvaluationEditable(found, { external: false, revision: opts.revision })) };
};

export type EvaluationDoc = InstanceType<typeof EvaluationModel>;

/**
 * Guarda de edição sem identidade (quem é o avaliador já foi conferido pelo chamador). Avaliador externo (magic link):
 * não é membro/participante — o convite é a autorização —, e a janela da sessão não se aplica (sem atraso).
 */
export const assertEvaluationEditable = async (found: EvaluationDoc, opts: { external: boolean; revision?: boolean }) => {
    // Avaliação de apresentação não tem evento nem sessão: a guarda é a da apresentação (em andamento + participante).
    let event: EditAccessInput["event"] = null;
    let session: EditAccessInput["session"] = null;
    let startedLate = false;
    let revising = false;
    if (found.contextType === "presentation") {
        const presentation = await loadPresentationEvaluationContext(found.presentationId);
        const memberBlock = getPresentationEvaluationBlock(presentation, String(found.evaluatorId), String(found.projectId));
        // Externo não é participante (o convite é a autorização), mas a vez do projeto vale para ele também.
        const presentationBlock =
            opts.external && memberBlock?.code === "EVALUATOR_NOT_PRESENTATION_MEMBER" && presentation
                ? getPresentationTurnBlock(presentation, String(found.projectId))
                : memberBlock;
        revising = !!opts.revision && canRevisePresentationEvaluation(presentation, found);
        if (presentationBlock) {
            throw presentationBlock.httpStatus === 403
                ? new ForbiddenError(presentationBlock.message, presentationBlock.code)
                : new ConflictError(presentationBlock.message, presentationBlock.code, presentationBlock.details);
        }
    }
    if (found.contextType === "event") {
        if (found.eventId) {
            const doc = await eventRepo.findEventByIdSelect(found.eventId, "status isArchived isDeleted memberIds organizerIds");
            if (!doc || doc.isDeleted) throw new NotFoundError("Evento não encontrado.");
            // Quem saiu (ou foi removido) do evento não edita nem envia mais — vale mesmo que a limpeza das avaliações dele tenha falhado.
            const memberIds = [...(doc.memberIds ?? []), ...(doc.organizerIds ?? [])].map(String);
            event = { status: doc.status, isArchived: doc.isArchived, isMember: opts.external || memberIds.includes(String(found.evaluatorId)), viaInvite: !!found.invite?.inviteId };
        }
        // A janela só importa para quem ainda não começou (a restrição vale para COMEÇAR).
        if (!opts.external && found.formAssignmentId && isNotStartedStatus(found.status)) {
            session = (await loadAvailabilityContext([String(found.formAssignmentId)])).get(String(found.formAssignmentId)) ?? null;
            if (session) startedLate = isLateStart(found.status, session.restricted, session.window);
        }
    }

    // Revisão: a guarda de estado olha a avaliação como "em andamento" (descartada/bloqueada continuam barrando).
    const evaluation = revising
        ? { status: "in_progress" as const, discarded: found.discarded, lockedAt: found.lockedAt, lockReason: found.lockReason }
        : found;
    const block = resolveEvaluationEditBlock({ event, evaluation, session });
    if (block) {
        throw block.httpStatus === 403
            ? new ForbiddenError(block.message, block.code)
            : new ConflictError(block.message, block.code, block.details);
    }
    return { startedLate };
};

/** Quem está agindo: membro (uid) ou externo (nome do convite) — muda só a autoria de activity/socket e o que é exclusivo de membro. */
export type EvaluationActor = { uid: string } | { externalName: string };
const actorUid = (actor: EvaluationActor) => ("uid" in actor ? actor.uid : null);
const actorExternalName = (actor: EvaluationActor) => ("externalName" in actor ? actor.externalName : undefined);

/** Externo não envia arquivo (anexo exige conta): as perguntas `file_upload` saem do form — validação e nota renormalizam sozinhas. */
export const withoutFileUploadQuestions = <T extends { sections?: unknown }>(form: T): T => ({
    ...form,
    sections: ((form.sections ?? []) as { content?: { type?: string; questionType?: string }[] }[]).map((section) => ({
        ...section,
        content: (section.content ?? []).filter((item) => !(item.type === "question" && item.questionType === "file_upload")),
    })),
});

export const updateEvaluationAnswersService = async (id: string, requesterUid: string, input: SaveAnswersInput): Promise<Evaluation> => {
    const { found, startedLate } = await assertEditable(id, requesterUid);
    return saveEvaluationAnswers(found, { startedLate, actor: { uid: requesterUid } }, input);
};

/** Autosave já autorizado (`assertEditable`, ou convite externo + `assertEvaluationEditable`). */
export const saveEvaluationAnswers = async (
    found: EvaluationDoc,
    ctx: { startedLate: boolean; actor: EvaluationActor },
    input: SaveAnswersInput,
): Promise<Evaluation> => {
    const id = String(found._id);
    const { startedLate } = ctx;
    const requesterUid = actorUid(ctx.actor);
    if (input.formRevision !== undefined) {
        const form = await formRepo.findFormByIdSelect(found.formId, "revision");
        assertSameFormRevision(input.formRevision, form?.revision);
    }
    if (input.answers) assertAttachmentRefs(found, input.answers);

    const updates: { answers?: IEvaluationAnswer[]; generalFeedback?: string; status?: EvaluationStatus; startedLate?: boolean } = {};
    if (input.answers) updates.answers = mergeAnswers(found.answers, input.answers);
    if (input.generalFeedback !== undefined) updates.generalFeedback = input.generalFeedback;
    // Autosave move status "scheduled"/"available" para "in_progress" — primeiro toque na avaliação.
    if (found.status === "scheduled" || found.status === "available") {
        updates.status = "in_progress";
        if (startedLate) updates.startedLate = true;
    }

    const updated = await EvaluationsRepository.updateEvaluationAnswers(id, updates);
    if (!updated) throw new NotFoundError("Avaliação não encontrada.");

    const out = fmt(updated);
    // 1º toque: o avaliador começou — vira atividade do evento em andamento (o socket do autosave já cobre o resto).
    if (updates.status === "in_progress") {
        void notifyEvaluationChange({
            eventId: found.eventId ? String(found.eventId) : null,
            evaluationId: id,
            projectId: String(found.projectId),
            formId: String(found.formId),
            actingUid: requesterUid,
            externalName: actorExternalName(ctx.actor),
            kind: "evaluation-started",
            subType: "evaluation_answers_saved",
            silent: true,
        });
    }
    // Apresentação: só o 1º toque muda o status do projeto (agendado → em avaliação) — o autosave comum não avisa a sala.
    if (found.presentationId && updates.status === "in_progress") emitPresentationChanged(String(found.presentationId), "evaluation");
    if (found.eventId) {
        // O save já está gravado: falha de socket não pode virar 500 no autosave.
        try {
            emitEvaluationUpdate(String(found.eventId), "evaluation_answers_saved", id, requesterUid ?? "external", out);
        } catch (err) {
            console.error("(updateEvaluationAnswers) Falha ao emitir socket:", err);
        }
    }
    return out;
};

export const submitEvaluationService = async (id: string, requesterUid: string, input: SubmitAnswersInput): Promise<Evaluation> => {
    const { found, startedLate } = await assertEditable(id, requesterUid, { revision: true });
    if (found.contextType === "event") await assertEvaluatorNotInProjectGroup(String(found.projectId), String(found.evaluatorId));
    return submitEvaluationAnswers(found, { startedLate, actor: { uid: requesterUid } }, input);
};

/** Envio já autorizado — validação, nota e notificações iguais para membro e externo (o conflito é checado pelo chamador). */
export const submitEvaluationAnswers = async (
    found: EvaluationDoc,
    ctx: { startedLate: boolean; actor: EvaluationActor },
    input: SubmitAnswersInput,
): Promise<Evaluation> => {
    const id = String(found._id);
    const { startedLate } = ctx;
    const requesterUid = actorUid(ctx.actor);
    const storedForm = await formRepo.findFormByIdAnyStateLean(found.formId);
    if (!storedForm) throw new NotFoundError("Formulário desta avaliação não foi encontrado.");
    const form = requesterUid ? storedForm : withoutFileUploadQuestions(storedForm);
    // Enviar contra uma versão que o avaliador não viu (ex.: pergunta nova obrigatória) não pode passar em silêncio.
    if (input.formRevision !== undefined) assertSameFormRevision(input.formRevision, form.revision);

    const draftAnswers = mergeAnswers(found.answers, input.answers);
    assertAttachmentRefs(found, draftAnswers);

    // Lógica condicional: o rascunho guarda o que foi respondido, mas só vale o que o avaliador viu no caminho final
    // (resposta de pergunta oculta ou de seção não percorrida é descartada; anexo dela vira órfão e é podado abaixo).
    const { activeQuestionIds } = resolveFormFlow(form.sections, toAnswersByQuestionId(draftAnswers));
    const mergedAnswers = draftAnswers.filter((answer) => activeQuestionIds.has(answer.questionId));

    const missing = findMissingRequiredQuestions(form.sections, mergedAnswers);
    if (missing.length > 0) {
        throw new BadRequestError(
            `Existem ${missing.length} questão(ões) obrigatória(s) sem resposta: ${missing.map((m) => m.question).join(", ")}`,
        );
    }

    const invalid = findInvalidAnswers(form.sections, mergedAnswers);
    if (invalid.length > 0) {
        throw new BadRequestError(
            `Existem ${invalid.length} resposta(s) inválida(s): ${invalid.map((i) => `"${i.question}": ${i.message}`).join(" ")}`,
        );
    }

    // A nota nasce no servidor, por modo (calculada / manual / sem nota) — o cliente só opina no modo manual.
    const grade = resolveSubmissionGrade({ form, answers: mergedAnswers, inputFinalGrade: input.finalGrade });

    // Comentário geral desligado no formulário: o servidor descarta o que veio (ou o rascunho) e grava vazio.
    const allowGeneralComment = form.settings?.evaluation?.allowGeneralComment !== false;

    const updated = await EvaluationsRepository.submitEvaluation(id, {
        answers: mergedAnswers,
        generalFeedback: allowGeneralComment ? (input.generalFeedback ?? found.generalFeedback) : "",
        ...(startedLate ? { startedLate: true } : {}),
        ...grade,
        formRevision: form.revision ?? 0,
    });
    if (!updated) throw new NotFoundError("Avaliação não encontrada.");

    await pruneUnreferencedAttachments(id, found, mergedAnswers);
    const out = fmt(updated);
    notifyEvaluationChange({
        eventId: found.eventId ? String(found.eventId) : null,
        evaluationId: id,
        projectId: String(found.projectId),
        formId: String(found.formId),
        actingUid: requesterUid,
        externalName: actorExternalName(ctx.actor),
        kind: "evaluation-completed",
        subType: "evaluation_submitted",
        data: out,
    });
    let result: Evaluation = out;
    if (found.presentationId) {
        // Enviou: o cronômetro da avaliação para (melhor esforço — o envio já está gravado). O estado pausado volta
        // na resposta para a tela de quem enviou parar na hora, mesmo sem o socket.
        const paused = await pauseRunningPresentationTimers(String(found.presentationId), { evaluationIds: [id] }).catch((err) => {
            console.error("(presentation timer) Falha ao pausar no envio:", err);
            return [];
        });
        emitPresentationChanged(String(found.presentationId), "evaluation");
        if (paused[0]) result = { ...out, timer: paused[0].timer } as Evaluation;
    } else if (found.eventId) {
        // Enviou: o cronômetro ENCERRA com o tempo usado (avaliação enviada não retoma). Volta na resposta também.
        const [stopped] = await stopEventEvaluationTimers(String(found.eventId), [id]);
        if (stopped) result = { ...out, timer: stopped.timer } as Evaluation;
    }
    // 1º envio do evento ⇒ conquista "responses" (barato nos envios seguintes: a conquista já está registrada).
    if (requesterUid) void checkMainTaskProgressIfPending(found.eventId ? String(found.eventId) : null, "responses", requesterUid);
    return result;
};
