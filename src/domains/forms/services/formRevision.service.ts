/**
 * Revisão do formulário PUBLICADO (PLANO_REVISAO_FORM_EM_ANDAMENTO, R1/R3). O form continua `published` o tempo todo
 * (a regra "form publicado → projeto publicado" fica intacta); a edição acontece num rascunho paralelo
 * (`revisionDraft`, editado pelo Yjs + PATCH de pontuação/configurações) e só vai ao ar em `publish`, numa troca
 * atômica. Os avaliadores seguem na versão publicada até lá (ou ficam pausados, se a organização escolher).
 */
import { Types } from "mongoose";
import { FormModel } from "../models/form.model";
import { normalizeFormSettings } from "../helpers/normalizeFormSettings";
import { referenceSectionImages, syncSectionImages } from "../helpers/syncSectionImages.helper";
import {
    classifyFormRevision,
    rematchRevisionIds,
    collectAnswerUsage,
    type FormRevisionClassification,
    type RevisionFormSide,
} from "../helpers/formRevisionClassifier.helper";
import { assertFormPublishable, fmt, notifyFormChange } from "./form.services";
import { releaseFormRevision } from "./formRevisionRelease";
import { EvaluationsRepository } from "@domains/evaluations/repositories/evaluations.repository";
import {
    emitEvaluationUpdate,
    fmt as fmtEvaluation,
    unlockEvaluationService,
} from "@domains/evaluations/services/evaluation.service";
import { markResultStale, refreshEventResultScale } from "@domains/evaluations/services/consolidation.service";
import { rescoreSubmittedGrade } from "@domains/evaluations/utils/scoring/submissionGrade.helper";
import { createFormVersionService } from "@domains/formVersions/services/formVersion.service";
import { freezeAndFlushFormDoc, flushActiveFormDoc, rehydrateFormDoc, setFormDocReadOnly } from "@resources/yjs/formYjsDoc";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { BadRequestError, ConflictError, NotFoundError } from "@utils/errors";
import { DEFAULT_FORM_SETTINGS } from "../helpers/defaultFormSettings";
import { normalizeFormSections } from "../helpers/normalizeFormContent.helper";
import { canEditForm } from "../helpers/canEditForm.helper";
import type { Form } from "@app-types/features/form/form.types";
import type { IFormScoringConfig, IFormSection, IFormSettings } from "@app-types/models/form.model.types";
import type { EventResourceSubType } from "@app-types/features/event/event.socket.types";

export type NewQuestionsPolicy = "not_applicable" | "reopen";

/**
 * Onde a revisão acontece. `event`: a permissão vem das rotas do evento; o rascunho das seções chega pelo Yjs; há
 * avaliações (pausa, renotar, consolidação). `single` (biblioteca): permissão = `canEditForm`; seções chegam pelo PATCH
 * do rascunho; sem avaliações — publicar só troca o conteúdo (e as cópias das apresentações ficam "desatualizadas").
 */
export type FormRevisionScope = { kind: "event"; eventId: string } | { kind: "single"; uid: string };

const eventIdOf = (scope: FormRevisionScope) => (scope.kind === "event" ? scope.eventId : null);

const REOPEN_REASON = "O formulário foi revisado pela organização — responda as novas perguntas e envie de novo.";

type LoadedForm = Awaited<ReturnType<typeof loadForm>>;

/** Form com o rascunho (que é `select: false`). 404 se não for deste evento, ou da biblioteca de quem não o edita. */
const loadForm = async (formId: string, scope: FormRevisionScope) => {
    if (!Types.ObjectId.isValid(formId)) throw new NotFoundError("Formulário não encontrado.");
    const form = await FormModel.findById(formId).select("+revisionDraft").lean();
    if (!form || form.isDeleted || form.type !== scope.kind) throw new NotFoundError("Formulário não encontrado.");
    if (scope.kind === "event" && String(form.eventId) !== String(scope.eventId)) {
        throw new NotFoundError("Formulário não encontrado.");
    }
    if (scope.kind === "single") {
        const userId = await resolveUserObjectId(scope.uid);
        if (!userId || !(await canEditForm(form, { uid: scope.uid, userId: String(userId) }))) {
            throw new NotFoundError("Formulário não encontrado.");
        }
    }
    return form;
};

const requireOpenRevision = (form: LoadedForm) => {
    if (!form.revisionState || !form.revisionDraft) {
        throw new ConflictError("Não há revisão aberta deste formulário.", "FORM_REVISION_NOT_OPEN");
    }
    return form.revisionDraft;
};

const publishedSide = (form: LoadedForm): RevisionFormSide => ({
    sections: (form.sections ?? []) as IFormSection[],
    settings: (form.settings ?? null) as IFormSettings | null,
    scoring: (form.scoring ?? null) as IFormScoringConfig | null,
});

/** Rascunho com os ids casados com o publicado (`rematchRevisionIds`) — prévia, renotar e publicação usam este. */
const draftSide = (form: LoadedForm, draft: NonNullable<LoadedForm["revisionDraft"]>): RevisionFormSide => ({
    sections: rematchRevisionIds((form.sections ?? []) as IFormSection[], (draft.sections ?? []) as IFormSection[]),
    settings: (draft.settings ?? null) as IFormSettings | null,
    scoring: (draft.scoring ?? null) as IFormScoringConfig | null,
});

const formOut = (form: unknown): Form => {
    const { revisionDraft: _draft, ...rest } = form as Record<string, unknown>;
    return fmt(rest as never);
};

/** Avisa os painéis/avaliadores das avaliações mexidas (best-effort: a operação já está gravada). Sem evento, nada a avisar. */
const emitEvaluations = async (eventId: string | null, formId: string, uid: string, subType: EventResourceSubType, ids: string[]) => {
    if (!eventId || ids.length === 0) return;
    try {
        const docs = await EvaluationsRepository.findEvaluationsByIds(ids);
        emitEvaluationUpdate(eventId, subType, formId, uid, docs.map((doc) => fmtEvaluation(doc)));
    } catch (err) {
        console.error(`(formRevision) Falha ao emitir ${subType}:`, err);
    }
};

const emitForm = (form: Form, uid: string, subType: EventResourceSubType) =>
    notifyFormChange(form, uid, subType, "form-updated", "", { skipActivity: true });

// ─── leitura ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** Estado + rascunho para o builder em modo revisão (as seções também chegam pelo Yjs; pontuação/configurações só por aqui). */
export const getFormRevisionService = async (formId: string, scope: FormRevisionScope) => {
    const form = await loadForm(formId, scope);
    const draft = requireOpenRevision(form);
    return {
        revision: form.revision ?? 0,
        state: form.revisionState,
        draft: { sections: draft.sections ?? [], scoring: draft.scoring ?? null, settings: draft.settings ?? null },
    };
};

/**
 * Prévia da publicação: o que muda, o que está bloqueado, quantas avaliações são afetadas e se o rascunho passaria na
 * validação de publicação. A publicação refaz tudo isto — a prévia é só informativa.
 */
export const getFormRevisionDiffService = async (formId: string, scope: FormRevisionScope) => {
    await flushActiveFormDoc(formId);
    const form = await loadForm(formId, scope);
    const draft = requireOpenRevision(form);
    const evaluations = await EvaluationsRepository.findEvaluationsForFormRevision(formId);
    const classification = classifyFormRevision(publishedSide(form), draftSide(form, draft), collectAnswerUsage(evaluations));

    let publishIssue: string | null = null;
    try {
        assertFormPublishable({ sections: draft.sections as IFormSection[], settings: draft.settings });
    } catch (err) {
        publishIssue = err instanceof Error ? err.message : "O rascunho não pode ser publicado.";
    }

    const completed = evaluations.filter((evaluation) => evaluation.status === "completed");
    return {
        revision: form.revision ?? 0,
        ...classification,
        publishIssue,
        counts: {
            completed: completed.length,
            completedNotDiscarded: completed.filter((evaluation) => !evaluation.discarded).length,
            inProgress: evaluations.filter((evaluation) => evaluation.status === "in_progress").length,
        },
    };
};

/** Antes de abrir: quantas avaliações a pausa alcançaria e quantas já estão bloqueadas (manual/retirada do projeto). */
export const getFormRevisionPausePreviewService = async (formId: string, scope: FormRevisionScope) => {
    await loadForm(formId, scope);
    return EvaluationsRepository.countPausableEvaluationsForForm(formId);
};

// ─── abrir / editar / descartar ──────────────────────────────────────────────────────────────────────────────────

export const openFormRevisionService = async (
    formId: string,
    scope: FormRevisionScope,
    uid: string,
    input: { pauseResponses?: boolean } = {},
) => {
    const form = await loadForm(formId, scope);
    if (form.status !== "published") {
        throw new ConflictError(
            "Só um formulário publicado é revisado — em rascunho, edite direto no construtor.",
            "FORM_NOT_PUBLISHED",
        );
    }
    if (form.revisionState) throw new ConflictError("Já existe uma revisão aberta deste formulário.", "FORM_REVISION_ALREADY_OPEN");

    // O rascunho ganha referências próprias de imagem/vídeo: editar/descartar o rascunho nunca apaga o que o publicado usa.
    const draftSections = await referenceSectionImages(form.sections as IFormSection[]);
    const startedById = await resolveUserObjectId(uid);
    // Pausa só existe no evento (form da biblioteca não tem avaliações).
    const pauseResponses = scope.kind === "event" && input.pauseResponses === true;

    const opened = await FormModel.findOneAndUpdate(
        { _id: formId, status: "published", revisionState: null },
        {
            $set: {
                revisionState: { startedAt: new Date(), startedById, pauseResponses },
                revisionDraft: { sections: draftSections, scoring: form.scoring ?? undefined, settings: form.settings ?? undefined },
            },
        },
        { new: true },
    ).lean();
    if (!opened) {
        await syncSectionImages([], draftSections); // perdeu a corrida: devolve as referências que acabou de criar
        throw new ConflictError("Já existe uma revisão aberta deste formulário.", "FORM_REVISION_ALREADY_OPEN");
    }

    const pausedIds = pauseResponses ? await EvaluationsRepository.lockOpenEvaluationsForFormRevision(formId, startedById) : [];
    setFormDocReadOnly(formId, false);

    const out = formOut(opened);
    emitForm(out, uid, "form_revision_opened");
    await emitEvaluations(eventIdOf(scope), formId, uid, "evaluation_locked", pausedIds);
    return { form: out, pausedCount: pausedIds.length };
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === "object" && !Array.isArray(value);

/** Caminhos das folhas de `value` até `depth` níveis (objetos mais fundos contam como folha). */
const leafPaths = (value: Record<string, unknown>, depth: number, prefix: string[] = []): string[][] =>
    Object.entries(value).flatMap(([key, child]) =>
        depth > 1 && isPlainObject(child) ? leafPaths(child, depth - 1, [...prefix, key]) : [[...prefix, key]],
    );

const valueAt = (value: unknown, path: string[]) =>
    path.reduce<unknown>((node, key) => (isPlainObject(node) ? node[key] : undefined), value);

/**
 * Pontuação/configurações do rascunho. Ambos chegam PARCIAIS — só o que o cliente mudou — e cada campo vira um `$set`
 * próprio: duas pessoas editando campos diferentes da revisão nunca desfazem uma à outra. `settings` tem 2 níveis
 * (grupo → campo), `scoring` 1. Sem objeto no rascunho ainda, grava o objeto inteiro.
 * Seções: no evento vêm do Yjs (recusadas aqui); na biblioteca vêm inteiras por aqui, como no PATCH do form em rascunho,
 * com as imagens contadas contra o próprio rascunho (referências próprias desde a abertura).
 */
export const updateFormRevisionDraftService = async (
    formId: string,
    scope: FormRevisionScope,
    uid: string,
    input: { scoring?: IFormScoringConfig; settings?: unknown; sections?: Record<string, unknown>[] },
) => {
    const form = await loadForm(formId, scope);
    const draft = requireOpenRevision(form);

    const set: Record<string, unknown> = {};
    if (input.sections !== undefined) {
        if (scope.kind === "event") {
            throw new BadRequestError("No formulário de evento as perguntas da revisão são salvas pelo editor colaborativo.");
        }
        set["revisionDraft.sections"] = await syncSectionImages(
            normalizeFormSections(input.sections),
            draft.sections as IFormSection[] | undefined,
        );
    }
    if (isPlainObject(input.scoring)) {
        if (!isPlainObject(draft.scoring)) set["revisionDraft.scoring"] = input.scoring;
        else for (const [key, value] of Object.entries(input.scoring)) set[`revisionDraft.scoring.${key}`] = value;
    }
    if (isPlainObject(input.settings)) {
        // Valida e completa contra o rascunho atual; grava só as folhas que vieram.
        const normalized = normalizeFormSettings(input.settings, (draft.settings as IFormSettings) ?? DEFAULT_FORM_SETTINGS);
        if (!isPlainObject(draft.settings)) set["revisionDraft.settings"] = normalized;
        else for (const path of leafPaths(input.settings, 2)) set[`revisionDraft.settings.${path.join(".")}`] = valueAt(normalized, path);
    }
    if (Object.keys(set).length === 0) throw new BadRequestError("Nada para atualizar no rascunho.");

    const updated = await FormModel.findOneAndUpdate({ _id: formId, revisionState: { $ne: null } }, { $set: set }, { new: true })
        .select("+revisionDraft")
        .lean();
    if (!updated?.revisionDraft) throw new ConflictError("Não há revisão aberta deste formulário.", "FORM_REVISION_NOT_OPEN");
    // Os outros editores da revisão buscam o rascunho de novo (GET …/revision) e aplicam o que mudou.
    emitForm(formOut(updated), uid, "form_revision_draft_updated");
    return {
        scoring: updated.revisionDraft.scoring ?? null,
        settings: updated.revisionDraft.settings ?? null,
        // Devolvidas só quando vieram: o front absorve os ids definitivos das imagens (temp/ → permanente).
        ...(input.sections !== undefined ? { sections: updated.revisionDraft.sections ?? [] } : {}),
    };
};

export const discardFormRevisionService = async (formId: string, scope: FormRevisionScope, uid: string) => {
    const form = await loadForm(formId, scope);
    requireOpenRevision(form);

    const { released, unlockedIds } = await releaseFormRevision(formId);
    if (!released) throw new ConflictError("Não há revisão aberta deste formulário.", "FORM_REVISION_NOT_OPEN");

    const out = formOut({ ...form, revisionState: null });
    emitForm(out, uid, "form_revision_discarded");
    await emitEvaluations(eventIdOf(scope), formId, uid, "evaluation_unlocked", unlockedIds);
    return { form: out, unlockedCount: unlockedIds.length };
};

// ─── publicar ────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Publica a revisão. Tudo que pode falhar é decidido ANTES de gravar (validação, bloqueios, confirmação, renotar a
 * seco); só então: marca as "não aplicáveis" (inócuo até a troca) → troca atômica do form (`revision++`) → grava as
 * notas → reabre (se escolhido) → libera a pausa → marca resultados defasados → versão + avisos.
 */
export const publishFormRevisionService = async (
    formId: string,
    scope: FormRevisionScope,
    uid: string,
    input: { newQuestionsPolicy?: NewQuestionsPolicy; confirmRemovals?: boolean } = {},
) => {
    const policy: NewQuestionsPolicy = input.newQuestionsPolicy ?? "not_applicable";
    const eventId = eventIdOf(scope);
    requireOpenRevision(await loadForm(formId, scope));

    // Congela o builder e grava o pendente: o rascunho lido abaixo é o final (ninguém edita durante a publicação).
    await freezeAndFlushFormDoc(formId);

    let form: LoadedForm;
    let classification: FormRevisionClassification;
    let plan: ReturnType<typeof planRescoring>;
    try {
        form = await loadForm(formId, scope);
        const draft = requireOpenRevision(form);
        assertFormPublishable({ sections: draft.sections as IFormSection[], settings: draft.settings });

        const evaluations = await EvaluationsRepository.findEvaluationsForFormRevision(formId);
        classification = classifyFormRevision(publishedSide(form), draftSide(form, draft), collectAnswerUsage(evaluations));

        if (classification.blocks.length > 0) {
            throw new ConflictError(
                `A revisão tem ${classification.blocks.length} mudança(s) que não podem ir ao ar com respostas já dadas.`,
                "FORM_REVISION_BLOCKED",
                { blocks: classification.blocks },
            );
        }
        if (classification.removedAnsweredQuestions.length > 0 && input.confirmRemovals !== true) {
            throw new ConflictError(
                "A revisão remove perguntas que já têm respostas — confirme para publicar (as respostas ficam guardadas e saem da nota).",
                "FORM_REVISION_CONFIRM_REMOVALS",
                { removedAnsweredQuestions: classification.removedAnsweredQuestions },
            );
        }

        plan = planRescoring(evaluations, draftSide(form, draft), classification.addedQuestionIds, policy);
        if (plan.failures.length > 0) {
            throw new ConflictError(
                `Não foi possível recalcular a nota de ${plan.failures.length} avaliação(ões): pergunta(s) manual(is) sem pontos — ${[...new Set(plan.failures.flatMap((f) => f.questionTitles))].join(", ")}.`,
                "FORM_REVISION_RESCORE_FAILED",
                { evaluationIds: plan.failures.map((f) => f.id) },
            );
        }
    } catch (err) {
        setFormDocReadOnly(formId, false); // nada foi gravado: o builder volta a editar o rascunho
        throw err;
    }

    const draft = form.revisionDraft!;

    // 1) "Não aplicáveis" antes da troca: ids ainda desconhecidos pelo form publicado ⇒ não mudam nenhuma nota.
    await EvaluationsRepository.addNotApplicableQuestions(plan.notApplicableIds, classification.addedQuestionIds);

    // 2) Troca atômica: só quem ainda encontra a revisão aberta publica.
    const updatedBy = await resolveUserObjectId(uid);
    const switched = await FormModel.findOneAndUpdate(
        { _id: formId, revisionState: { $ne: null } },
        {
            $set: {
                sections: draftSide(form, draft).sections,
                scoring: draft.scoring,
                settings: draft.settings,
                revisionState: null,
                revisionDraft: null,
                updatedBy,
            },
            $inc: { revision: 1 },
        },
        { new: true },
    ).lean();
    if (!switched) {
        setFormDocReadOnly(formId, false);
        throw new ConflictError("A revisão foi fechada por outra pessoa enquanto era publicada.", "FORM_REVISION_NOT_OPEN");
    }
    // O doc ativo ainda tem o rascunho como o builder o deixou: alinha com o publicado (ids casados por
    // `rematchRevisionIds`), senão uma próxima revisão aberta na mesma sessão voltaria com os ids trocados.
    rehydrateFormDoc(formId, (switched.sections as IFormSection[]) ?? [], true);
    // O rascunho virou o publicado (com as referências dele); as do publicado anterior são soltas.
    await syncSectionImages([], form.sections as IFormSection[]);

    // 3) Notas, reabertura, pausa e consolidação.
    await EvaluationsRepository.setRescoredGrades(plan.rescored);

    const reopenedIds: string[] = [];
    for (const id of plan.reopenIds) {
        try {
            await unlockEvaluationService(id, uid, { reason: REOPEN_REASON });
            reopenedIds.push(id);
        } catch (err) {
            console.error(`(formRevision) Falha ao reabrir a avaliação ${id}:`, err);
        }
    }

    const unlockedIds = await EvaluationsRepository.unlockFormRevisionLocks(formId);
    if (eventId) {
        await Promise.all([...plan.affectedProjectIds].map((projectId) => markResultStale(eventId, projectId)));
        await refreshEventResultScale(eventId); // a revisão pode ter mudado a nota máxima do formulário
    }

    // 4) Histórico + avisos (best-effort: a revisão já está no ar).
    try {
        await createFormVersionService(
            formId,
            {
                title: switched.title,
                sections: switched.sections as unknown as Record<string, unknown>[],
                header: switched.header as never,
                theme: switched.theme as never,
                settings: switched.settings as unknown as Record<string, unknown>,
                scoring: switched.scoring as never,
                trigger: "publish",
            },
            uid,
        );
    } catch (err) {
        console.error("(formRevision) Falha ao gravar a versão da revisão:", err);
    }

    const out = formOut(switched);
    const revision = switched.revision ?? 1;
    const summary = [
        plan.rescored.length > 0 ? `${plan.rescored.length} avaliação(ões) renotada(s)` : null,
        reopenedIds.length > 0 ? `${reopenedIds.length} reaberta(s)` : null,
    ]
        .filter(Boolean)
        .join(", ");
    notifyFormChange(
        out,
        uid,
        "form_revised",
        "form-revised",
        `Formulário ${bold(out.title)} foi revisado (revisão ${revision})${summary ? ` — ${summary}` : ""}.`,
    );
    await emitEvaluations(eventId, formId, uid, "evaluation_rescored", plan.rescored.map((row) => row.id));
    await emitEvaluations(eventId, formId, uid, "evaluation_unlocked", unlockedIds);

    return {
        form: out,
        revision,
        rescoredCount: plan.rescored.length,
        reopenedCount: reopenedIds.length,
        notApplicableCount: plan.notApplicableIds.length,
        unlockedCount: unlockedIds.length,
    };
};

/**
 * Plano de notas da publicação (puro sobre o que já foi lido): para cada avaliação ENVIADA decide se reabre (política
 * "reopen" + há questão nova + não descartada — descartada não reabre) ou se é renotada com as novas questões como
 * "não aplicáveis". Renotar é feito a seco aqui: qualquer falha impede a publicação inteira.
 */
const planRescoring = (
    evaluations: Awaited<ReturnType<typeof EvaluationsRepository.findEvaluationsForFormRevision>>,
    newForm: RevisionFormSide,
    addedQuestionIds: string[],
    policy: NewQuestionsPolicy,
) => {
    const completed = evaluations.filter((evaluation) => evaluation.status === "completed");
    const reopen = policy === "reopen" && addedQuestionIds.length > 0;

    const reopenIds: string[] = [];
    const notApplicableIds: string[] = [];
    const rescored: { id: string; finalGrade: number | null; finalPercentage: number | null; gradeSource: "calculated" | "manual" | null }[] = [];
    const failures: { id: string; questionTitles: string[] }[] = [];
    const affectedProjectIds = new Set<string>();

    for (const evaluation of completed) {
        const id = String(evaluation._id);
        affectedProjectIds.add(String(evaluation.projectId));
        if (reopen && !evaluation.discarded) {
            reopenIds.push(id);
            continue;
        }
        if (addedQuestionIds.length > 0) notApplicableIds.push(id);
        const result = rescoreSubmittedGrade({
            form: { sections: newForm.sections, settings: newForm.settings, scoring: newForm.scoring },
            answers: evaluation.answers ?? [],
            notApplicableQuestionIds: [...(evaluation.notApplicableQuestionIds ?? []), ...addedQuestionIds],
            previousPercentage: evaluation.finalPercentage,
        });
        if (result.ok) rescored.push({ id, ...result.grade });
        else failures.push({ id, questionTitles: result.questionTitles });
    }

    return { reopenIds, notApplicableIds, rescored, failures, affectedProjectIds };
};

export const FormRevisionService = {
    get: getFormRevisionService,
    diff: getFormRevisionDiffService,
    pausePreview: getFormRevisionPausePreviewService,
    open: openFormRevisionService,
    updateDraft: updateFormRevisionDraftService,
    discard: discardFormRevisionService,
    publish: publishFormRevisionService,
};
