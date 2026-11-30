import { Form } from "@app-types/features/form/form.types";
import { FormRepository } from "../repositories/form.repository";
import { FormAssignmentRepository } from "@domains/formAssignments/repositories/formAssignment.repository";
import { getFormAttentionReasons } from "../helpers/formAttention.helper";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import { withFormSnapshotUrl } from "@utils/helpers/image/resolveAvatarUrl.helper";
import * as userRepo from "@domains/users/repositories/user.repository";
import { getRecentActivityForResource } from "@domains/activities/services/eventActivity.service";
import { EventActivityLogEntry } from "@app-types/features/activity/activity.types";
import { countFormFields } from "../helpers/mapFormSortToDatabase";
import { buildFormSectionSummaries, FormSectionSummaryDto } from "../helpers/buildFormSectionSummaries.helper";
import { findEventIdsForMember } from "@domains/events/repositories/eventMembers.repository";
import * as eventListingService from "@domains/events/services/eventListing.service";
import { findListedEventIds } from "@domains/events/repositories/eventCore.repository";
import { IMPORTABLE_EVENT_FORMS_PREVIEW_LIMIT, ListMyFormsOpts, ListOpts, ListResult, MyFormsCountScope, MyFormsScope, NO_MATCH_ID, RECENT_FORMS_WINDOW_MS, countResponsesByForms, enrichForManagement, enrichWithCreatedBy, enrichWithEventNames, fmt, toImportableFormItem } from "./form.shared";
import { getFormsEditingNowService } from "./formInsights.service";
import { assertEventFormOwnership } from "./formAccess.service";

/**
 * Lista com paginação, busca e sort. `sort === "mostFields"` não é um campo
 * persistido (é a contagem de campos por form) — precisa buscar tudo,
 * ordenar em memória e paginar depois (mesmo padrão do "mostProjects" em
 * Discipline).
 */
export const listFormsService = async ({
  search = "",
  type = null,
  eventId = null,
  eventIds = null,
  ownerId = null,
  status = null,
  visibility = null,
  sort = null,
  needsAttention = null,
  page = 1,
  limit = 10,
  ids = null,
  editorId = null,
  withOpenRevision = null,
  visibleTo = null,
  publicOnly = null,
  ownerIdOrEventIds = null,
  workedBy = null,
  excludeId = null,
}: ListOpts): Promise<ListResult & { attentionTotal?: number }> => {
  const skip = (page - 1) * limit;

  // Forms do evento: "Em atenção" (ver formAttention.helper) precisa saber quais forms têm vínculo — 1 distinct
  // pro evento. Sem evento não há essa noção, e o filtro é ignorado.
  const isEventForms = type === "event" && !!eventId;
  const attention = isEventForms
    ? { linkedFormIds: await FormAssignmentRepository.findFormIdsWithAssignmentByEvent(eventId!) }
    : null;
  const baseOpts = { search, type, eventId, eventIds, ownerId, status, visibility, needsAttention: needsAttention ? attention : null, ids, editorId, withOpenRevision, visibleTo, publicOnly, ownerIdOrEventIds, workedBy, excludeId };

  const finish = async (pageItems: Form[], total: number) => {
    const enriched = await enrichForManagement(pageItems);
    return {
      items: isEventForms ? enriched.map((f) => ({ ...f, attentionReasons: getFormAttentionReasons(f) })) : enriched,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      // Total do evento em atenção, independente dos outros filtros
      attentionTotal: attention
        ? await FormRepository.count({ type, eventId, needsAttention: attention })
        : undefined,
    };
  };

  // "Mais respostas": a contagem não é campo do Form — ordena em memória, como "mostFields".
  if (sort === "most_responses") {
    const all = await FormRepository.findAllForComputedSort(baseOpts);
    const counts = await countResponsesByForms(all.map((f) => String(f._id)));
    const sorted = [...all].sort((a, b) => (counts.get(String(b._id)) ?? 0) - (counts.get(String(a._id)) ?? 0));
    return finish(sorted.slice(skip, skip + limit).map((f) => fmt<Form>(f)), sorted.length);
  }

  if (sort === "mostFields") {
    const all = await FormRepository.findAllForComputedSort(baseOpts);
    const sorted = [...all].sort((a, b) => countFormFields(b) - countFormFields(a));
    return finish(sorted.slice(skip, skip + limit).map((f) => fmt<Form>(f)), sorted.length);
  }

  const [rawItems, total] = await Promise.all([
    FormRepository.findPaged({ ...baseOpts, sort: sort ?? undefined, skip, limit }),
    FormRepository.count(baseOpts),
  ]);
  return finish(rawItems.map((f) => fmt<Form>(f)), total);
};

/**
 * Agrega os 3 escopos de "Meus Formulários":
 * - `individual`: exatamente `GET /forms` de hoje (`ownerId: uid, type: "single"`).
 * - `project`: forms `event` de todos os eventos em que o usuário é membro.
 * - `all`: a união do que o usuário vê — os próprios (qualquer status), os `event` dos eventos de que
 *   participa e os `visibility:"public"` + `status:"published"` de qualquer dono (ver `visibleTo` em FormRepository);
 *   nunca o rascunho público de terceiros fora dos seus eventos, nem `unlisted` de terceiros (só por link direto).
 * - `mine`: tudo de que é dono (avulso e de evento). `public`: o catálogo público de qualquer dono.
 * `counts` roda os 3 escopos em paralelo sempre, independente do `scope`
 * ativo, pro toggle de abas no frontend não precisar de 3 requisições — nunca
 * aplica `editedByMe` (é só um filtro extra da listagem ativa, não do badge).
 */
export const listMyFormsService = async ({
  uid,
  scope = "individual",
  search = "",
  status = null,
  sort = null,
  page = 1,
  limit = 10,
  editedByMe = false,
  editingNow = false,
  withOpenRevision = false,
  excludeFormId = null,
}: ListMyFormsOpts): Promise<ListResult & { counts: Record<MyFormsCountScope, number>; statusCounts: Record<"draft" | "published" | "archived" | "closed", number> }> => {
  const requesterOid = await resolveUserObjectId(uid);
  const ownerId = requesterOid ? String(requesterOid) : uid;
  const eventIds = requesterOid ? await findEventIdsForMember(requesterOid) : [];

  const scopedOpts: Record<MyFormsScope, ListOpts> = {
    individual: { type: "single", ownerId },
    project: { type: "event", eventIds, editorId: editedByMe ? ownerId : null },
    all: { visibleTo: { ownerId, eventIds } },
    mine: { ownerId },
    public: { publicOnly: true },
    worked: { workedBy: { ownerId, eventIds } },
  };

  const editingNowIds = editingNow ? (await getFormsEditingNowService(uid)).map((item) => item.formId) : null;
  const activeOpts: ListOpts = editingNowIds
    ? { ...scopedOpts[scope], ids: editingNowIds.length ? editingNowIds : [NO_MATCH_ID] }
    : scopedOpts[scope];

  const [activeResult, individualCount, projectCount, allCount, mineCount, publicCount, statusCounts] = await Promise.all([
    listFormsService({ ...activeOpts, search, status, sort, page, limit, withOpenRevision, excludeId: excludeFormId }),
    FormRepository.count({ type: "single", ownerId }),
    FormRepository.count({ type: "event", eventIds }),
    FormRepository.count({ visibleTo: { ownerId, eventIds } }),
    FormRepository.count({ ownerId }),
    FormRepository.count({ publicOnly: true }),
    // Só do escopo ativo e sem `status`/`search`: os chips de status mostram o total de cada status da aba.
    FormRepository.countByStatus({ ...scopedOpts[scope], needsAttention: null }),
  ]);

  const withEventNames = await enrichWithEventNames(activeResult.items);
  const items = await enrichWithCreatedBy(withEventNames as (Form & { createdBy?: string | null })[]);

  return {
    ...activeResult,
    items: items as unknown as Form[],
    counts: { individual: individualCount, project: projectCount, all: allCount, mine: mineCount, public: publicCount },
    statusCounts,
  };
};

/**
 * Feed global de "editados recentemente" — cross-usuário e
 * cross-tipo. Janela fixa de 48h (`lastEditedAt`): fora dela, retorna vazio,
 * nunca relaxa o filtro pra preencher com forms mais antigos. Arquivados
 * sempre ficam de fora; privados só entram se `uid` for dono/criador/editor
 * do form (ver `FormRepository.findRecent`) — a exclusão de forms `event`
 * vinculados a um evento privado só dá pra fazer aqui, depois de saber quais
 * eventIds aparecem no resultado (a privacidade do evento "vaza" pro form
 * dentro dele).
 */
export const listRecentFormsService = async (limit = 10, uid?: string) => {
  const cutoff = new Date(Date.now() - RECENT_FORMS_WINDOW_MS);
  const userOid = await resolveUserObjectId(uid);
  const raw = await FormRepository.findRecent(cutoff, userOid);

  const candidateEventIds = [
    ...new Set(raw.filter((f: any) => f.type === "event" && f.eventId).map((f: any) => String(f.eventId))),
  ];
  const listedEventIds = await findListedEventIds(candidateEventIds);
  const visible = raw.filter((f: any) => f.type !== "event" || !f.eventId || listedEventIds.has(String(f.eventId)));
  const limited = visible.slice(0, limit);

  const createdByIds = [...new Set(limited.filter((f: any) => f.createdBy).map((f: any) => String(f.createdBy)))];
  const usersById = await userRepo.findUsersByIdsLean(createdByIds);

  const items = limited.map((f: any) => ({
    formId: String(f._id),
    title: f.title,
    type: f.type,
    status: f.status,
    eventId: f.eventId ? String(f.eventId) : undefined,
    fieldCount: countFormFields(f),
    lastEditedAt: new Date(f.updatedAt).toISOString(),
    formSnapshotUrl: withFormSnapshotUrl(f).formSnapshotUrl,
    createdBy: f.createdBy ? usersById.get(String(f.createdBy)) : undefined,
  }));
  return enrichWithEventNames(items as any);
};

/**
 * Aba "Recentes" da sidebar de Importar Questões — só forms que o requester
 * pode reutilizar: os próprios (`single`) + forms de eventos onde é membro
 * (`event`). Diferente do scope "all" de `listMyFormsService`: nunca inclui
 * form público de outro dono — é "meus formulários pra importar", não
 * "catálogo público".
 */
export const listImportableFormsService = async ({
  uid,
  search = "",
  page = 1,
  limit = 10,
  excludeFormId = null,
}: {
  uid: string;
  search?: string;
  page?: number;
  limit?: number;
  excludeFormId?: string | null;
}) => {
  const requesterOid = await resolveUserObjectId(uid);
  const ownerId = requesterOid ? String(requesterOid) : uid;
  const eventIds = requesterOid ? await findEventIdsForMember(requesterOid) : [];

  const result = await listFormsService({
    ownerIdOrEventIds: { ownerId, eventIds },
    search,
    page,
    limit,
    excludeId: excludeFormId,
  });

  const withEventNames = await enrichWithEventNames(result.items);
  return { ...result, items: withEventNames.map(toImportableFormItem) };
};

/**
 * Aba "Eventos" da sidebar de Importar Questões — pagina os EVENTOS do
 * usuário (reaproveita `getUserEventsPaginated`), cada um com um preview
 * capado de forms (mais recentes primeiro) + contagem total real (nunca
 * `forms.length` pós-corte, ver `findFormsPreview`). Evento sem nenhum form
 * ainda aparece, com `forms: []` — igual ao comportamento atual do
 * mock/card, não filtra "só eventos com form".
 */
export const listImportableEventFoldersService = async ({
  uid,
  search = "",
  page = 1,
  limit = 10,
  previewLimit = IMPORTABLE_EVENT_FORMS_PREVIEW_LIMIT,
  excludeFormId = null,
}: {
  uid: string;
  search?: string;
  page?: number;
  limit?: number;
  previewLimit?: number;
  excludeFormId?: string | null;
}) => {
  const eventsResult = await eventListingService.getUserEventsPaginated(uid, page, limit, { search });
  const eventIds = eventsResult.events.map((e) => e.id);
  const previewByEventId = await FormRepository.findFormsPreview(eventIds, previewLimit, excludeFormId);

  const folders = eventsResult.events.map((e) => {
    const preview = previewByEventId.get(e.id);
    const forms = (preview?.items ?? []).map((f: any) => toImportableFormItem(fmt<Form>(f)));
    return {
      eventId: e.id,
      eventName: e.name,
      eventImage: e.imageUrl ?? null,
      formsCount: preview?.total ?? 0,
      forms,
    };
  });

  return {
    items: folders,
    total: eventsResult.total,
    page: eventsResult.page,
    limit: eventsResult.limit,
    totalPages: eventsResult.totalPages,
  };
};

/**
 * Batch de "itens só" (seções/conteúdo) pra sidebar de Importar Questões —
 * nunca o form inteiro (sem settings/theme/header). Autorização (dono OU
 * membro do evento do form) é aplicada na própria query do repositório
 * (`findFormItemsForImport`), não aqui — combinada com `_id: {$in: ids}` na
 * mesma query, nunca um `$in` desacompanhado.
 */
export const listFormItemsForImportService = async (ids: string[], uid: string) => {
  const requesterOid = await resolveUserObjectId(uid);
  const ownerId = requesterOid ? String(requesterOid) : uid;
  const eventIds = requesterOid ? await findEventIdsForMember(requesterOid) : [];
  const raw = await FormRepository.findItemsForImport(ids, { ownerId, eventIds });
  return raw.map((f: any) => ({
    id: String(f._id),
    title: f.title,
    description: f.description,
    type: f.type,
    sections: f.sections ?? [],
    // Só usado hoje pela exportação Google Forms (header.title/.description
    // viram o título/descrição visíveis do form exportado, e o banner vira o
    // primeiro imageItem) — inofensivo pro painel de importação, que ignora
    // campos que não conhece.
    header: f.header,
  }));
};

/**
 * Detail page (GET by id): mesma coisa que `assertEventFormOwnership`, mais
 * `recentActivity`. Separado do assert de ownership porque este último
 * também é usado nos caminhos de escrita (update/delete/publish/archive/
 * restore/duplicate), onde essa query extra seria desperdício.
 */
export const getFormDetailService = async (
  formId: string,
  eventId: string,
): Promise<
  Omit<Form, "sections"> & { sections: FormSectionSummaryDto[]; recentActivity: EventActivityLogEntry[] }
> => {
  const form = await assertEventFormOwnership(formId, eventId);
  const [enrichedForm] = await enrichForManagement([form]);
  const recentActivity = await getRecentActivityForResource(eventId, "formId", form.id);
  return {
    ...enrichedForm,
    sections: buildFormSectionSummaries(enrichedForm.sections),
    recentActivity,
    attentionReasons: getFormAttentionReasons({
      ...enrichedForm,
      sectionsCount: enrichedForm.sections?.length ?? 0,
    }),
  };
};
