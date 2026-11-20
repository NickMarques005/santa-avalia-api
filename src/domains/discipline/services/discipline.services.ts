import { IDiscipline } from "@app-types/models/discipline.model";
import {
  Discipline,
  DisciplineComputedFields,
  DisciplineWithComputed,
} from "@app-types/features/discipline/discipline.types";
import { AcademicResponsible } from "@app-types/shared/academicResponsible.types";
import { TemplateDiscipline } from "@app-types/features/template/template.types";
import { DisciplineRepository } from "../repositories/discipline.repository";
import { ConflictError, NotFoundError, userSafeMessage } from "@utils/errors";
import { TemplateDisciplineModel } from "@domains/templates/discipline/models/template-discipline.model";
import { TemplateDisciplineRepository } from "@domains/templates/discipline/repositories/template-discipline.repository";
import { ProjectModel } from "@domains/projects/models/project.model";
import { DisciplineModel } from "../models/discipline.model";
import { nameKey } from "@utils/helpers/search/accentInsensitiveRegex.helper";
import { objectStorageService } from "@resources/storage/services/objectStorage.service";
import { TEMP_FOLDER } from "@app-types/storage/storagePaths.types";
import { Types } from "mongoose";
import * as userRepo from "@domains/users/repositories/user.repository";
import { buildActivityActor } from "@domains/activities/helpers/buildActivityActor.helper";
import { getRecentActivityForResource, recordEventActivity } from "@domains/activities/services/eventActivity.service";
import { recordBulkActivity } from "@domains/activities/helpers/recordBulkActivity.helper";
import { buildBulkActivityMessage } from "@domains/activities/helpers/bulkActivityMessage.helper";
import { emitResourceSocket } from "@domains/events/helpers/emitResourceSocket.helper";
import { EventActivityKind, EventActivityLogEntry } from "@app-types/features/activity/activity.types";
import { EventResourceSubType } from "@app-types/features/event/event.socket.types";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import {
  processAcademicResponsiblesForCreate,
  processAcademicResponsiblesForUpdate,
} from "@utils/helpers/academicResponsible/academicResponsibleImage.helper";
import { assertTemplatePermission } from "@domains/templates/shared/templatePermission.helper";
import { withAvatarUrl } from "@utils/helpers/image/resolveAvatarUrl.helper";
import { createEntityFormatter } from "@utils/helpers/format/entityFormatter.helper";
import formatEntityId from "@utils/helpers/format/formatEntityId.helpers";
import {
  DisciplineAcademicResponsibleFilterValue,
  DisciplineLinkageFilterValue,
  DisciplineTypeFilterValue,
} from "../helpers/parseQuery";
import { bold } from "@utils/helpers/format/inlineMarkup.helper";

const fmt = createEntityFormatter<Discipline>(withAvatarUrl);

/**
 * Aplicar/usar um template segue a mesma regra de "Ver/aplicar" da tabela de
 * permissões do RDN de Templates — `personal` de outro usuário não pode ser
 * usado só por saber o id.
 */
const assertCanViewTemplate = async (
  tpl: { ownerId?: Types.ObjectId | null; visibility: string; isEditableByOthers?: boolean },
  actorUid: string | null | undefined,
  isAdmin: boolean,
) => {
  const actorOid = await resolveUserObjectId(actorUid);
  assertTemplatePermission(
    {
      ownerId: tpl.ownerId ? String(tpl.ownerId) : null,
      visibility: tpl.visibility as "personal" | "shared" | "global",
      isEditableByOthers: tpl.isEditableByOthers,
    },
    actorOid ? String(actorOid) : null,
    isAdmin,
    "view",
  );
};

/**
 * EventActivity + socket kind:"resource" para mudanças em Discipline.
 * Best-effort/fire-and-forget — nunca deve derrubar a resposta da request.
 * Disciplinas sem eventId (fora de escopo desta tarefa) não emitem nada, já
 * que não há room de evento pra transmitir.
 */
const notifyDisciplineChange = async (
  discipline: Discipline,
  userId: string | null | undefined,
  subType: EventResourceSubType,
  kind: EventActivityKind,
  message: string,
  opts?: { skipActivity?: boolean },
) => {
  if (!discipline.eventId) return;
  try {
    const actingUser = userId ? await userRepo.findUserByUid(userId) : null;
    const actor = actingUser ? buildActivityActor(actingUser) : undefined;

    // skipActivity: usado pelo bulk (deleteManyDisciplinesService), que grava
    // 1 única EventActivity resumindo o lote inteiro em vez de 1 por item.
    if (!opts?.skipActivity) {
      await recordEventActivity({
        eventId: discipline.eventId,
        kind,
        scope: "discipline",
        message,
        entity: { type: "discipline", label: discipline.name },
        actor,
        resources: { disciplineId: discipline.id },
      });
    }

    emitResourceSocket(
      discipline.eventId,
      "discipline",
      subType,
      discipline.id,
      actor?.id ?? userId ?? "system",
      subType === "discipline_deleted" ? undefined : discipline,
    );
  } catch (err) {
    console.error("(notifyDisciplineChange) Falha ao registrar activity/emitir socket:", err);
  }
};

/** Payload de template de disciplina — snapshot independente aplicado por cópia. */
type DisciplineTemplatePayload = {
  name: string;
  description?: string;
  avatarUrl?: string | null;
  academicResponsibles?: AcademicResponsible[];
};

/**
 * true quando os campos submetidos são idênticos aos valores "canônicos" do
 * template selecionado — ou seja, a disciplina nasce sem nenhuma edição em
 * cima do template.
 */
const matchesTemplatePayload = (
  submitted: {
    name: string;
    description?: string;
    avatarUrl?: string | null;
    academicResponsibles?: AcademicResponsible[];
  },
  tpl: DisciplineTemplatePayload,
): boolean => {
  return (
    submitted.name === tpl.name &&
    (submitted.description ?? "") === (tpl.description ?? "") &&
    (submitted.avatarUrl ?? null) === (tpl.avatarUrl ?? null) &&
    JSON.stringify(submitted.academicResponsibles ?? []) === JSON.stringify(tpl.academicResponsibles ?? [])
  );
};

type CreateOpts = {
  name: string;
  description?: string;
  eventId?: string | null;
  presentationId?: string | null;
  createdBy?: string | null;
  image?: { url: string; imageId: string | null } | null;
  academicResponsibles?: AcademicResponsible[] | null;
  // se vier, a disciplina registra a linhagem do template (usageCount/snapshot) —
  // mesmo padrão de applyDisciplineTemplateService, mas sem exigir um endpoint
  // separado já que aqui o usuário pode ter editado nome/descrição/imagem por
  // cima do template.
  templateId?: string | null;
  isAdmin?: boolean;
  // lote: o chamador grava 1 EventActivity resumindo tudo
  skipActivity?: boolean;
};

export type CreateManyDisciplinesResult = {
  created: Discipline[];
  failed: { name: string; reason: string }[];
};

export type DeleteManyDisciplinesResult = {
  deleted: string[];
  failed: { id: string; reason: string }[];
};

type ListOpts = {
  search?: string;
  eventId?: string | null;
  page?: number;
  limit?: number;
  type?: DisciplineTypeFilterValue;
  linkage?: DisciplineLinkageFilterValue;
  academicResponsible?: DisciplineAcademicResponsibleFilterValue;
  sort?: string;
  ids?: string[] | null;
};

type ListResult = {
  items: DisciplineWithComputed[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

/** Contagem de projetos vinculados — nunca gravada como campo, sempre calculada na leitura. */
const computeDisciplineFields = async (
  disciplineId: string,
): Promise<DisciplineComputedFields> => {
  const projectsCount = Types.ObjectId.isValid(disciplineId)
    ? await ProjectModel.countDocuments({
        disciplineIds: disciplineId,
        isDeleted: false,
      })
    : 0;
  // Não há hoje vínculo avaliador↔disciplina persistido em lugar nenhum do
  // backend — retornar undefined explicitamente em vez de inventar uma
  // contagem sem fonte de dados real.
  return { projectsCount, evaluatorsCount: undefined };
};

/**
 * Cria disciplina "do zero" (sem template). Para criar a partir de um
 * template, usar `applyDisciplineTemplateService`.
 * Evita duplicidade por (eventId + name).
 */
export const createDisciplineService = async (opts: CreateOpts): Promise<Discipline> => {
  const { name, eventId = null, presentationId = null, createdBy = null, description = "" } = opts;

  const existing = await DisciplineRepository.findByNameAndEvent(name, eventId, presentationId);
  if (existing) {
    throw new ConflictError(`Disciplina com esse nome já existe ${presentationId ? "nesta apresentação" : "neste evento"}.`);
  }

  let disciplineImage = opts.image ?? null;
  if (disciplineImage?.imageId?.startsWith(`${TEMP_FOLDER}/`)) {
    const moved = await objectStorageService.moveImageFromTemp(disciplineImage.imageId, "discipline");
    disciplineImage = { url: moved.newUrl, imageId: moved.newPublicId };
  }

  const academicResponsibles = await processAcademicResponsiblesForCreate(opts.academicResponsibles);

  // createdBy chega como Firebase UID (req.user.uid) — o schema espera o
  // ObjectId do documento User, nunca o UID cru.
  const createdByOid = await resolveUserObjectId(createdBy);

  // templateId opcional (criação livre com base num template, mas com campos já
  // possivelmente editados pelo usuário) — só registra a linhagem, não copia
  // valores do template por cima do que o usuário mandou.
  let templateLineage: {
    templateId?: string;
    templateSnapshot?: IDiscipline["templateSnapshot"];
  } = {};
  // true só quando o que foi submetido é idêntico ao template escolhido —
  // se o usuário editou qualquer campo (no configurar-disciplina) antes de
  // enviar, já nasce como personalizada.
  let isTemplate = false;
  if (opts.templateId) {
    const tpl = await TemplateDisciplineModel.findById(opts.templateId).lean();
    if (tpl) {
      await assertCanViewTemplate(tpl, createdBy, opts.isAdmin ?? false);
      templateLineage = {
        templateId: opts.templateId,
        templateSnapshot: {
          id: tpl._id?.toString?.(),
          name: tpl.name,
          description: tpl.description ?? "",
          avatarUrl: tpl.avatarUrl ?? null,
          academicResponsibles: tpl.academicResponsibles ?? [],
        },
      };
      isTemplate = matchesTemplatePayload(
        { name, description, avatarUrl: disciplineImage?.url ?? null, academicResponsibles },
        {
          name: tpl.name,
          description: tpl.description ?? "",
          avatarUrl: tpl.avatarUrl ?? null,
          academicResponsibles: tpl.academicResponsibles ?? [],
        },
      );
    }
  }

  const payload: Partial<IDiscipline> & { createdBy?: Types.ObjectId | null } = {
    name,
    description,
    eventId: eventId || null,
    presentationId: presentationId || null,
    image: disciplineImage,
    academicResponsibles,
    createdBy: createdByOid,
    isTemplate,
    ...templateLineage,
  };

  const created = await DisciplineRepository.create(payload);

  if (opts.templateId) {
    await TemplateDisciplineRepository.incrementUsage(opts.templateId).catch(() => null);
  }

  const disciplineOut = fmt<Discipline>(created);
  notifyDisciplineChange(
    disciplineOut,
    createdBy,
    "discipline_created",
    "discipline-created",
    `Disciplina ${bold(disciplineOut.name)} foi criada.`,
    { skipActivity: opts.skipActivity },
  );
  return disciplineOut;
};

type DisciplineOwner = { eventId?: string | null; presentationId?: string | null };

/** nameKey → id das disciplinas vivas do dono; o índice único só barra nome idêntico, isto barra "Matematica" × "Matemática". */
const loadDisciplineKeys = async ({ eventId = null, presentationId = null }: DisciplineOwner) => {
  const docs = await DisciplineModel.find({ eventId, presentationId, isDeleted: false }).select("_id name").lean();
  return new Map(docs.map((d) => [nameKey(d.name), String(d._id)]));
};

const recordDisciplinesCreatedActivity = async (eventId: string | null | undefined, actor: string | null | undefined, count: number) => {
  if (!eventId || count === 0) return;
  await recordBulkActivity(
    eventId,
    actor,
    "discipline-created",
    "discipline",
    buildBulkActivityMessage(count, "disciplina", "disciplinas", "criada", "criadas"),
  );
};

/**
 * Cria várias disciplinas do mesmo dono numa só chamada (painel em lote e
 * importação CSV). Loop sequencial; item com erro ou nome já existente
 * (ignorando acento/caixa) vai para `failed` sem abortar o lote. 1 única
 * EventActivity resume o lote; cada item ainda emite seu socket.
 */
export const createManyDisciplinesService = async (
  items: CreateOpts[],
): Promise<CreateManyDisciplinesResult> => {
  const created: Discipline[] = [];
  const failed: { name: string; reason: string }[] = [];
  if (items.length === 0) return { created, failed };

  const owner = { eventId: items[0].eventId, presentationId: items[0].presentationId };
  const taken = await loadDisciplineKeys(owner);

  for (const item of items) {
    const key = nameKey(item.name);
    if (taken.has(key)) {
      failed.push({ name: item.name, reason: "Já existe uma disciplina com esse nome." });
      continue;
    }
    try {
      const discipline = await createDisciplineService({ ...item, ...owner, skipActivity: true });
      created.push(discipline);
      taken.set(key, discipline.id);
    } catch (err: any) {
      failed.push({ name: item.name, reason: userSafeMessage(err, "Erro ao criar disciplina") });
    }
  }

  await recordDisciplinesCreatedActivity(owner.eventId, items[0].createdBy, created.length);
  return { created, failed };
};

export type ResolveDisciplinesByNameResult = {
  /** nameKey → id (existentes + criadas agora) */
  ids: Map<string, string>;
  created: string[];
  /** nameKey → motivo, para as que não existiam e não puderam ser criadas */
  failed: Map<string, string>;
};

/** Importação de projetos: disciplinas citadas por nome; as que faltam nascem agora. */
export const resolveDisciplinesByNameService = async (
  owner: DisciplineOwner,
  names: string[],
  createdBy?: string | null,
): Promise<ResolveDisciplinesByNameResult> => {
  const ids = await loadDisciplineKeys(owner);
  const created: string[] = [];
  const failed = new Map<string, string>();

  const missing = new Map<string, string>();
  for (const raw of names) {
    const name = raw.trim().replace(/\s+/g, " ");
    const key = nameKey(name);
    if (key && !ids.has(key) && !missing.has(key)) missing.set(key, name);
  }

  for (const [key, name] of missing) {
    try {
      const discipline = await createDisciplineService({ name, ...owner, createdBy, skipActivity: true });
      ids.set(key, discipline.id);
      created.push(discipline.name);
    } catch (err: any) {
      failed.set(key, userSafeMessage(err, "Erro ao criar disciplina"));
    }
  }

  await recordDisciplinesCreatedActivity(owner.eventId, createdBy, created.length);
  return { ids, created, failed };
};

/**
 * Aplica um template da biblioteca (`TemplateDisciplineModel`) criando uma
 * disciplina nova e independente no evento — snapshot de
 * name/description/avatarUrl/academicResponsibles, nunca vínculo vivo.
 * Editar o template depois não afeta disciplinas já criadas a partir dele.
 */
export const applyDisciplineTemplateService = async (
  eventId: string,
  templateId: string,
  createdBy?: string | null,
  isAdmin = false,
): Promise<Discipline> => {
  const tpl = await TemplateDisciplineModel.findById(templateId).lean();
  if (!tpl) throw new NotFoundError("Template não encontrado.");
  await assertCanViewTemplate(tpl, createdBy, isAdmin);

  const name = tpl.name;

  const existing = await DisciplineRepository.findByNameAndEvent(name, eventId);
  if (existing) throw new ConflictError("Disciplina com esse nome já existe para este evento.");

  const createdByOid = await resolveUserObjectId(createdBy);

  const created = await DisciplineRepository.create({
    name,
    description: tpl.description ?? "",
    eventId,
    // TemplateDiscipline só tem avatarUrl (sem conceito de image/imageId) —
    // vira o `image` da disciplina, que passa a ser a única fonte de
    // avatarUrl computado (ver withAvatarUrl).
    image: tpl.avatarUrl ? { url: tpl.avatarUrl, imageId: null } : null,
    academicResponsibles: tpl.academicResponsibles ?? [],
    createdBy: createdByOid,
    // esse fluxo copia os campos do template verbatim, sem passo de edição
    // do usuário no meio — por construção sempre nasce "ainda é o template".
    isTemplate: true,
    templateId,
    templateSnapshot: {
      id: tpl._id?.toString?.(),
      name: tpl.name,
      description: tpl.description ?? "",
      avatarUrl: tpl.avatarUrl ?? null,
      academicResponsibles: tpl.academicResponsibles ?? [],
    },
  });

  await TemplateDisciplineRepository.incrementUsage(templateId).catch(() => null);

  const disciplineOut = fmt<Discipline>(created);
  notifyDisciplineChange(
    disciplineOut,
    createdBy,
    "discipline_created",
    "discipline-template-applied",
    `Disciplina ${bold(disciplineOut.name)} foi criada a partir de um template.`,
  );
  return disciplineOut;
};

/**
 * Promove uma disciplina existente a template da biblioteca — snapshot
 * independente em `TemplateDisciplineModel`. A disciplina de origem não é
 * alterada nem passa a referenciar o template criado. Sempre nasce
 * `personal` — promover a `shared`/`global` é uma ação separada
 * (ver template-discipline.service.ts).
 *
 * Devolve o TEMPLATE recém-criado (não a disciplina de origem) — espelha
 * promoteFormToTemplateService (form-template.service.ts). O frontend
 * (useCreateDisciplineTemplateBehavior) precisa do id do template pra
 * aplicar os metadados escolhidos (nome/descrição/tags) e a visibilidade
 * logo em seguida.
 */
export const saveDisciplineAsTemplateService = async (
  disciplineId: string,
  createdBy?: string | null,
): Promise<TemplateDiscipline> => {
  const discipline = await DisciplineRepository.findByIdLean(disciplineId);
  if (!discipline) throw new NotFoundError("Disciplina não encontrada.");

  const createdByOid = await resolveUserObjectId(createdBy);

  const created = await TemplateDisciplineModel.create({
    name: discipline.name,
    description: discipline.description ?? "",
    templateType: "discipline",
    avatarUrl: discipline.image?.url ?? null,
    academicResponsibles: discipline.academicResponsibles ?? [],
    ownerId: createdByOid,
    visibility: "personal",
    usageCount: 0,
    createdBy: createdByOid,
  });

  return formatEntityId(created, { removeV: true, dateToIso: true, deep: false }) as TemplateDiscipline;
};

/** Compara pelo campo de sort canônico — mesmo critério usado no path direto do banco. */
const compareDisciplinesBySort = (
  a: { name: string; createdAt?: unknown },
  b: { name: string; createdAt?: unknown },
  sort?: string,
): number => {
  switch (sort) {
    case "nameDesc":
      return b.name.localeCompare(a.name);
    case "dateAsc":
      return new Date(a.createdAt as any).getTime() - new Date(b.createdAt as any).getTime();
    case "dateDesc":
      return new Date(b.createdAt as any).getTime() - new Date(a.createdAt as any).getTime();
    case "nameAsc":
    default:
      return a.name.localeCompare(b.name);
  }
};

/**
 * Lista com paginação, busca, filtro de tipo/vinculação e sort — usado pela
 * tabela de disciplinas do evento (EventDisciplineControls).
 *
 * `linkage` e o sort "mostProjects" dependem de projectsCount, que não é um
 * campo persistido em Discipline (é calculado a partir de Project) — nesses
 * casos usa o caminho "computado": busca todas as disciplinas que batem em
 * search/type/eventId, cruza com a contagem de projetos do evento, filtra/
 * ordena/pagina em memória. Sem filtro de vinculação nem sort por projetos,
 * usa o caminho direto (find + sort + skip + limit no banco).
 */
export const listDisciplinesService = async ({
  search = "",
  eventId = null,
  page = 1,
  limit = 10,
  type = "all",
  linkage = "all",
  academicResponsible = "all",
  sort,
  ids = null,
}: ListOpts): Promise<ListResult> => {
  const skip = (page - 1) * limit;
  // ids explícitos = busca compacta por documentos específicos, dispensa o
  // caminho computado (linkage/mostProjects não fazem sentido aqui).
  const needsComputedPath = !ids && (linkage !== "all" || sort === "mostProjects");

  if (!needsComputedPath) {
    const [rawItems, total] = await Promise.all([
      DisciplineRepository.findPaged({ search, eventId, type, academicResponsible, ids, sort, skip, limit }),
      DisciplineRepository.count({ search, eventId, type, academicResponsible, ids }),
    ]);
    const items = await Promise.all(
      rawItems.map(async (d: any) => ({
        ...fmt<Discipline>(d),
        ...(await computeDisciplineFields(String(d._id))),
      })),
    );
    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  const [allItems, countMap] = await Promise.all([
    DisciplineRepository.findAllForComputedFilter({ search, eventId, type, academicResponsible }),
    eventId
      ? DisciplineRepository.getProjectsCountMapForEvent(eventId)
      : Promise.resolve(new Map<string, number>()),
  ]);

  let withCounts = allItems.map((d: any) => ({
    doc: d,
    projectsCount: countMap.get(String(d._id)) ?? 0,
  }));

  if (linkage === "linked") withCounts = withCounts.filter((x) => x.projectsCount > 0);
  else if (linkage === "unlinked") withCounts = withCounts.filter((x) => x.projectsCount === 0);

  withCounts.sort((a, b) =>
    sort === "mostProjects"
      ? b.projectsCount - a.projectsCount || a.doc.name.localeCompare(b.doc.name)
      : compareDisciplinesBySort(a.doc, b.doc, sort),
  );

  const total = withCounts.length;
  const items = withCounts.slice(skip, skip + limit).map(({ doc, projectsCount }) => ({
    ...fmt<Discipline>(doc),
    projectsCount,
    evaluatorsCount: undefined,
  }));

  return {
    items,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};

/** Recupera disciplina por id, com campos calculados (projectsCount/evaluatorsCount). */
export const getDisciplineByIdService = async (id: string): Promise<DisciplineWithComputed> => {
  const found = await DisciplineRepository.findById(id);
  if (!found) throw new NotFoundError("Disciplina não encontrada.");
  const computed = await computeDisciplineFields(id);
  return { ...fmt<Discipline>(found), ...computed };
};

/**
 * Toda rota de disciplina é aninhada em `/events/:eventId/disciplines` — sem
 * isso, alguém com permissão no evento A poderia ler/editar/remover uma
 * disciplina do evento B só sabendo o id.
 */
export const assertDisciplineBelongsToEvent = async (
  id: string,
  eventId: string,
): Promise<DisciplineWithComputed> => {
  const discipline = await getDisciplineByIdService(id);
  if (discipline.eventId !== eventId) {
    throw new NotFoundError("Disciplina não encontrada neste evento.");
  }
  return discipline;
};

/**
 * Detail page (GET by id): mesma coisa que `assertDisciplineBelongsToEvent`,
 * mais `recentActivity`. Separado do assert de ownership porque este último
 * também é usado nos caminhos de escrita (update/delete/template), onde essa
 * query extra seria desperdício.
 */
export const getDisciplineDetailService = async (
  id: string,
  eventId: string,
): Promise<DisciplineWithComputed & { recentActivity: EventActivityLogEntry[] }> => {
  const discipline = await assertDisciplineBelongsToEvent(id, eventId);
  const recentActivity = await getRecentActivityForResource(eventId, "disciplineId", discipline.id);
  return { ...discipline, recentActivity };
};

/** Atualiza disciplina */
export const updateDisciplineService = async (
  id: string,
  updates: Partial<
    Pick<
      IDiscipline,
      "name" | "description" | "image" | "academicResponsibles"
    >
  >,
  updatedBy?: string,
): Promise<Discipline> => {
  const current = await DisciplineRepository.findById(id);

  let newImage = updates.image;
  if (newImage?.imageId?.startsWith(`${TEMP_FOLDER}/`)) {
    const oldImageId = current?.image?.imageId ?? null;

    const moved = await objectStorageService.moveImageFromTemp(newImage.imageId, "discipline");
    newImage = { url: moved.newUrl, imageId: moved.newPublicId };
    updates = { ...updates, image: newImage };

    if (oldImageId && oldImageId !== moved.newPublicId) {
      try {
        await objectStorageService.deleteImage(oldImageId);
      } catch (err) {
        console.warn("(updateDisciplineService) Falha ao deletar imagem antiga do Cloudinary:", err);
      }
    }
  }

  if (updates.academicResponsibles) {
    updates = {
      ...updates,
      academicResponsibles: await processAcademicResponsiblesForUpdate(
        current?.academicResponsibles,
        updates.academicResponsibles,
      ),
    };
  }

  // Reavalia isTemplate: só faz sentido pra disciplinas que nasceram de um
  // template (têm templateSnapshot) — compara os valores pós-edição contra
  // o snapshot guardado na criação. Editar de volta pros valores originais
  // também volta a marcar como template (reavaliação simétrica, não é um
  // flag que só desliga).
  let isTemplateUpdate: { isTemplate?: boolean } = {};
  if (current?.templateSnapshot) {
    const snapshot = current.templateSnapshot;
    const mergedName = updates.name ?? current.name;
    const mergedDescription = updates.description ?? current.description ?? "";
    const mergedAvatarUrl =
      "image" in updates ? (updates.image?.url ?? null) : (current.image?.url ?? null);
    const mergedAcademicResponsibles =
      "academicResponsibles" in updates
        ? (updates.academicResponsibles ?? [])
        : (current.academicResponsibles ?? []);

    const stillMatchesTemplate =
      mergedName === (snapshot.name ?? "") &&
      mergedDescription === (snapshot.description ?? "") &&
      mergedAvatarUrl === (snapshot.avatarUrl ?? null) &&
      JSON.stringify(mergedAcademicResponsibles) === JSON.stringify(snapshot.academicResponsibles ?? []);

    isTemplateUpdate = { isTemplate: stillMatchesTemplate };
  }

  const updatedByOid = await resolveUserObjectId(updatedBy);
  const updated = await DisciplineRepository.updateById(id, {
    ...updates,
    ...isTemplateUpdate,
    updatedBy: updatedByOid,
  });
  if (!updated) throw new NotFoundError("Disciplina não encontrada.");
  const disciplineOut = fmt<Discipline>(updated);
  notifyDisciplineChange(
    disciplineOut,
    updatedBy,
    "discipline_updated",
    "discipline-updated",
    `Disciplina ${bold(disciplineOut.name)} foi atualizada.`,
  );
  return disciplineOut;
};

/**
 * Rompe o vínculo Project.disciplineIds -> disciplina ao excluí-la — sem
 * isso, projetos ficam apontando para uma disciplina que não existe mais
 * (mesmo padrão de FormAssignmentService.cascadeUnlink* usado em
 * project.service.ts/form.services.ts para o vínculo form<->projeto).
 */
const cascadeUnlinkDisciplineFromProjects = async (disciplineId: string): Promise<void> => {
  await ProjectModel.updateMany(
    { disciplineIds: disciplineId },
    { $pull: { disciplineIds: new Types.ObjectId(disciplineId) } },
  );
};

/** Remove (soft-delete por padrão, hard se flag) */
export const deleteDisciplineService = async (
  id: string,
  deletedBy?: string,
  hard = false,
  opts?: { skipActivity?: boolean },
): Promise<Discipline | null> => {
  if (hard) {
    const deleted = await DisciplineRepository.hardDeleteById(id);
    if (!deleted) return null;
    await cascadeUnlinkDisciplineFromProjects(id);
    const disciplineOut = fmt<Discipline>(deleted);
    notifyDisciplineChange(
      disciplineOut,
      deletedBy,
      "discipline_deleted",
      "discipline-deleted",
      `Disciplina ${bold(disciplineOut.name)} foi removida.`,
      opts,
    );
    return disciplineOut;
  }
  const deletedByOid = await resolveUserObjectId(deletedBy);
  const deleted = await DisciplineRepository.softDeleteById(id, deletedByOid);
  if (!deleted) throw new NotFoundError("Disciplina não encontrada.");

  // Mesmo em soft delete, o vínculo precisa ser rompido de verdade (não só
  // "escondido") — se a disciplina for restaurada depois, o vínculo tem que
  // ser refeito manualmente, não ressurgir sozinho nos projetos.
  await cascadeUnlinkDisciplineFromProjects(id);

  const disciplineOut = fmt<Discipline>(deleted);
  notifyDisciplineChange(
    disciplineOut,
    deletedBy,
    "discipline_deleted",
    "discipline-deleted",
    `Disciplina ${bold(disciplineOut.name)} foi removida.`,
    opts,
  );
  return disciplineOut;
};

/**
 * Bulk-delete (item opcional do RDN de Disciplinas) — loop sequencial não
 * transacional, mesmo padrão de createManyDisciplinesService: item com erro
 * não aborta o lote, entra em `failed` e os demais continuam. Cada id passa
 * por assertDisciplineBelongsToEvent — sem isso alguém com permissão no
 * evento A poderia apagar uma disciplina do evento B só sabendo o id.
 *
 * Activity: cada item ainda emite seu socket individual (pra listas em tempo
 * real reagirem item a item), mas SKIPA a EventActivity individual
 * (`skipActivity`) — no fim do lote, 1 única linha resume tudo ("Foram
 * removidas N disciplinas do evento."), nunca 1 linha por item.
 */
export const deleteManyDisciplinesService = async (
  ids: string[],
  eventId: string,
  deletedBy?: string,
): Promise<DeleteManyDisciplinesResult> => {
  const deleted: string[] = [];
  const failed: { id: string; reason: string }[] = [];

  for (const id of ids) {
    try {
      await assertDisciplineBelongsToEvent(id, eventId);
      await deleteDisciplineService(id, deletedBy, false, { skipActivity: true });
      deleted.push(id);
    } catch (err: any) {
      failed.push({ id, reason: userSafeMessage(err, "Erro ao remover disciplina") });
    }
  }

  if (deleted.length > 0) {
    await recordBulkActivity(
      eventId,
      deletedBy,
      "discipline-deleted",
      "discipline",
      buildBulkActivityMessage(deleted.length, "disciplina", "disciplinas", "removida", "removidas"),
    );
  }

  return { deleted, failed };
};

export interface UnlinkDisciplineProjectsResult {
  unlinkedCount: number;
  unlinkedProjectIds: string[];
}

/**
 * Desvincula a disciplina de N projetos em lote (RDN-3, Fase L) — 1
 * `updateMany` no lugar de N `findByIdAndUpdate`. `projectIds` omitido/vazio
 * = resolve sozinho todos os projetos do evento que hoje têm essa
 * disciplina vinculada.
 */
export const unlinkDisciplineFromProjectsService = async (
  disciplineId: string,
  eventId: string,
  projectIds: string[] | undefined,
  updatedBy?: string,
): Promise<UnlinkDisciplineProjectsResult> => {
  const filter: Record<string, unknown> = {
    eventId,
    disciplineIds: disciplineId,
    isDeleted: false,
  };
  if (projectIds && projectIds.length > 0) {
    filter._id = { $in: projectIds.filter((pid) => Types.ObjectId.isValid(pid)) };
  }

  const affected = await ProjectModel.find(filter).select("_id").lean();
  const affectedIds = affected.map((p) => String(p._id));
  if (affectedIds.length === 0) {
    return { unlinkedCount: 0, unlinkedProjectIds: [] };
  }

  await ProjectModel.updateMany(
    { _id: { $in: affectedIds } },
    { $pull: { disciplineIds: new Types.ObjectId(disciplineId) } },
  );

  const discipline = await getDisciplineByIdService(disciplineId);
  notifyDisciplineChange(
    discipline,
    updatedBy,
    "discipline_updated",
    "discipline-updated",
    `Disciplina ${bold(discipline.name)} foi desvinculada de ${affectedIds.length} projeto(s).`,
  );

  return { unlinkedCount: affectedIds.length, unlinkedProjectIds: affectedIds };
};

export const DisciplineService = {
  createDisciplineService,
  createManyDisciplinesService,
  resolveDisciplinesByNameService,
  applyDisciplineTemplateService,
  saveDisciplineAsTemplateService,
  listDisciplinesService,
  getDisciplineByIdService,
  assertDisciplineBelongsToEvent,
  getDisciplineDetailService,
  updateDisciplineService,
  deleteDisciplineService,
  deleteManyDisciplinesService,
  unlinkDisciplineFromProjectsService,
};
