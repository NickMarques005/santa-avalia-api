import { Types } from "mongoose";
import { FormVersionRepository } from "../repositories/formVersion.repository";
import { CreateFormVersionInput } from "../dtos/formVersion.dto";
import {
  FormVersion,
  FormVersionDetail,
  FormVersionListItem,
} from "@app-types/features/formVersion/formVersion.types";
import { IFormHeader, IFormSection, IFormSettings } from "@app-types/models/form.model.types";
import { BadRequestError, NotFoundError } from "@utils/errors";
import { resolveUserObjectId } from "@utils/helpers/user/resolveUserObjectId.helper";
import createEntityFormatter from "@utils/helpers/format/entityFormatter.helper";
import { FormService } from "@domains/forms/services/form.services";
import * as userRepo from "@domains/users/repositories/user.repository";
import { AssetService } from "@domains/assets/services/asset.service";
import { extractImageIdsFromDocument } from "@domains/assets/helpers/extractImageIdsFromDocument.helper";
import { resolveFormSnapshotField } from "@domains/forms/helpers/syncSectionImages.helper";
import { hashFormVersionContent } from "../helpers/hashFormVersionContent.helper";
import { countChangedSectionUnits } from "../helpers/countChangedSectionUnits.helper";
import { isAutoVersioningEnabled } from "@domains/formGlobalSettings/services/formGlobalSettings.service";

const fmt = createEntityFormatter<FormVersion>();
const fmtListItem = createEntityFormatter<FormVersionListItem>();

type ListResult = {
  items: FormVersionListItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

/**
 * Poda checkpoints além do cap — decrementa os assets referenciados por cada
 * versão removida (AssetService) ANTES de apagar o documento (falha
 * fechado: se o decremento der erro, a versão não é apagada, evitando
 * vazar uma referência de asset que nunca mais seria decrementada).
 */
const pruneOldFormVersions = async (formId: string): Promise<void> => {
  const excess = await FormVersionRepository.findExcess(formId);
  if (excess.length === 0) return;

  await Promise.all(
    excess.map((version) =>
      AssetService.decrementRefs(
        extractImageIdsFromDocument({
          sections: version.sections as IFormSection[] | undefined,
          header: version.header as IFormHeader | undefined,
          formSnapshot: version.formSnapshot,
        }),
      ),
    ),
  );

  await FormVersionRepository.deleteByIds(excess.map((version) => version._id));
};

const formatVersionListItem = async (doc: any): Promise<FormVersionListItem> => {
  const formatted = fmtListItem(doc);
  const createdByUser = doc.createdBy
    ? ((await userRepo.findUsersByIdsLean([String(doc.createdBy)])).get(String(doc.createdBy)) ?? null)
    : null;
  return { ...formatted, createdBy: createdByUser };
};

/**
 * `periodic`: 2h = intervalo mínimo entre versões automáticas, agindo como
 * rede de segurança baseada em tempo pra sessões longas de edição contínua
 * (decisão explícita do usuário — antes o servidor só impunha 45s, quase sem
 * throttle de verdade). `manual`/`publish` continuam sem esse piso — são
 * intenção explícita do usuário. `leave` NÃO usa esse piso como gatilho
 * (ver `LEAVE_EDIT_THRESHOLD` abaixo) — só como intervalo mínimo entre
 * versões quando a edição já é grande o bastante.
 */
const VERSION_MIN_INTERVAL_MS = 2 * 60 * 60 * 1000;
/** manual/publish são intenção explícita do usuário — só guarda contra duplo-clique/loop de script. */
const EXPLICIT_TRIGGER_MIN_INTERVAL_MS = 5 * 1000;
/**
 * Nº mínimo de seções/questões alteradas desde a última versão pra o
 * trigger `"leave"` (usuário saindo do builder) criar uma versão nova —
 * critério de "edição suficiente" confirmado com o usuário (contagem de
 * unidades estruturais, não diff de texto — ver
 * `countChangedSectionUnits.helper.ts`). Diferente de `periodic`, o "leave"
 * NUNCA cria versão só por ter passado tempo — precisa desse volume mínimo
 * de edição, não importa há quanto tempo foi a última versão.
 */
const LEAVE_EDIT_THRESHOLD = 3;

type VersionCreationDecision =
  | { create: true }
  | { create: false; reason: "debounce" | "dedupe" | "insufficient-edits" };

/**
 * Decide se vale a pena persistir um novo checkpoint — espelha e IMPÕE no
 * servidor o que hoje só existe como debounce/dedupe em memória no client
 * (RDN Segurança Form Builder, P0.3 + P1.5). `latest` é a última versão do
 * mesmo form, se existir.
 */
const decideVersionCreation = (latest: any | null, input: CreateFormVersionInput): VersionCreationDecision => {
  if (!latest) return { create: true };

  const latestAgeMs = Date.now() - new Date(latest.createdAt).getTime();

  if (input.trigger !== "periodic" && input.trigger !== "leave") {
    // manual/publish: sempre cria, mesmo se conteúdo idêntico — é intenção
    // explícita do usuário. Só barra duplo-clique/loop de script.
    if (latestAgeMs < EXPLICIT_TRIGGER_MIN_INTERVAL_MS) return { create: false, reason: "debounce" };
    return { create: true };
  }

  const sameContent =
    hashFormVersionContent(input) ===
    hashFormVersionContent({
      sections: latest.sections,
      header: latest.header,
      theme: latest.theme,
      settings: latest.settings,
      scoring: latest.scoring,
      formSnapshot: latest.formSnapshot,
    });
  if (sameContent) return { create: false, reason: "dedupe" };

  // "leave" NUNCA fura o piso só por idade — precisa de edição "grande o
  // bastante" (LEAVE_EDIT_THRESHOLD) mesmo se já fazem >2h da última versão.
  // Antes, qualquer edição (por menor que fosse) virava versão nova no leave
  // assim que a janela de 2h passava — exatamente o caso mais comum
  // (sessão de trabalho normal), o que na prática desligava o filtro de
  // "edição suficiente" pra esse trigger. O piso de 2h age só como intervalo
  // MÍNIMO (linha abaixo), nunca como gatilho automático, pro "leave".
  if (input.trigger === "leave") {
    const changedUnits = countChangedSectionUnits(latest.sections, input.sections as unknown as IFormSection[]);
    if (changedUnits >= LEAVE_EDIT_THRESHOLD) return { create: true };
    return { create: false, reason: "insufficient-edits" };
  }

  // "periodic": piso de 2h age como rede de segurança baseada em tempo,
  // independente do tamanho da edição — cobre sessões longas de edição
  // contínua sem exigir um volume mínimo de mudança.
  if (latestAgeMs >= VERSION_MIN_INTERVAL_MS) return { create: true };

  return { create: false, reason: "debounce" };
};

/** Cria um checkpoint restaurável. Poda os mais antigos além do cap logo em seguida. */
export const createFormVersionService = async (
  formId: string,
  input: CreateFormVersionInput,
  createdBy?: string | null,
  // Só na rota de form de EVENTO: `settings.formBuilder.autoVersioningEnabled` do evento vence a preferência pessoal.
  eventAutoVersioning?: boolean | null,
): Promise<{ item: FormVersionListItem | null; created: boolean }> => {
  const latest = await FormVersionRepository.findLatest(formId);

  // Versionamento automático (`periodic`/`leave`) pode ser desligado nas
  // Configurações Globais do usuário — `manual`/`publish` são intenção
  // explícita e nunca são afetados por essa flag.
  if (input.trigger === "periodic" || input.trigger === "leave") {
    const autoVersioningEnabled = eventAutoVersioning ?? (await isAutoVersioningEnabled(createdBy));
    if (!autoVersioningEnabled) {
      console.warn(
        `(form-version) create ignorado — formId=${formId} trigger=${input.trigger} motivo=auto-versioning-disabled createdBy=${createdBy ?? "desconhecido"}`,
      );
      return { item: latest ? await formatVersionListItem(latest) : null, created: false };
    }
  }

  const decision = decideVersionCreation(latest, input);
  if (!decision.create) {
    console.warn(
      `(form-version) create ignorado — formId=${formId} trigger=${input.trigger} motivo=${decision.reason} createdBy=${createdBy ?? "desconhecido"}`,
    );
    return { item: latest ? await formatVersionListItem(latest) : null, created: false };
  }

  const createdByOid = await resolveUserObjectId(createdBy);

  // Screenshot 1:1 desta versão — `resolveFormSnapshotField` decide se move o
  // upload novo de temp/ pra permanente ou, quando o `contentHash` bate com o
  // da última versão (captura pixel-idêntica, mudança fora do recorte visível
  // do thumbnail), descarta o upload redundante e reaproveita o asset atual
  // (mesmo padrão de `updateFormService`, form.services.ts, pro `Form.formSnapshot`).
  const resolvedSnapshot = await resolveFormSnapshotField(
    latest?.formSnapshot
      ? { url: latest.formSnapshot.url, imageId: latest.formSnapshot.imageId ?? null, contentHash: latest.formSnapshot.contentHash ?? null }
      : null,
    input.formSnapshot ?? null,
    "additive",
  );

  const created = await FormVersionRepository.create({
    formId: new Types.ObjectId(formId),
    title: input.title,
    sections: input.sections as unknown as IFormSection[],
    header: input.header,
    theme: input.theme,
    settings: input.settings as unknown as IFormSettings | undefined,
    scoring: input.scoring,
    formSnapshot: resolvedSnapshot,
    trigger: input.trigger,
    createdBy: createdByOid,
  });

  // Toda versão criada é uma referência independente que precisa sobreviver
  // mesmo se a imagem for removida do form ativo depois — ver AssetService.
  // Cobre também o screenshot: se acabou de mover de temp, esta é a
  // primeira referência (count 0→1); se é o mesmo asset do Form atual
  // (reaproveitado, sem upload novo), isto soma mais uma referência sobre a
  // que o Form já mantém (ex.: count 1→2) — nunca cria um asset duplicado.
  await AssetService.incrementRefs(
    extractImageIdsFromDocument({
      sections: created.sections as IFormSection[] | undefined,
      header: created.header as IFormHeader | undefined,
      formSnapshot: created.formSnapshot,
    }),
  );

  await pruneOldFormVersions(formId);

  return { item: await formatVersionListItem(created), created: true };
};

export const listFormVersionsService = async (
  formId: string,
  page = 1,
  limit = 10,
): Promise<ListResult> => {
  const skip = (page - 1) * limit;
  const [rawItems, total] = await Promise.all([
    FormVersionRepository.findPaged(formId, skip, limit),
    FormVersionRepository.count(formId),
  ]);

  // `createdBy` cru é só o ObjectId — o frontend (`FormBuilderVersionEntry`)
  // espera um `CompactCollaborator` populado, mesmo padrão de
  // `listRecentFormsService` (form.services.ts).
  const createdByIds = [
    ...new Set(rawItems.filter((i: any) => i.createdBy).map((i: any) => String(i.createdBy))),
  ];
  const usersById = await userRepo.findUsersByIdsLean(createdByIds);

  const items: FormVersionListItem[] = rawItems.map((item: any) => {
    const formatted = fmtListItem(item);
    return {
      ...formatted,
      createdBy: item.createdBy ? (usersById.get(String(item.createdBy)) ?? null) : null,
    };
  });

  return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
};

export const getFormVersionByIdService = async (
  formId: string,
  versionId: string,
): Promise<FormVersionDetail> => {
  const found: any = await FormVersionRepository.findById(formId, versionId);
  if (!found) throw new NotFoundError("Versão não encontrada.");

  const createdBy = found.createdBy
    ? ((await userRepo.findUsersByIdsLean([String(found.createdBy)])).get(String(found.createdBy)) ?? null)
    : null;

  const base = fmt(found);

  // O frontend (`FormBuilderVersionDetail`) espera o corpo restaurável
  // aninhado em `snapshot`, separado dos metadados de topo — não espalhado
  // na raiz como o documento Mongoose é armazenado.
  return {
    id: base.id,
    formId: base.formId,
    title: base.title,
    trigger: base.trigger,
    createdAt: base.createdAt,
    createdBy,
    snapshot: {
      title: base.title,
      sections: base.sections,
      header: base.header,
      theme: base.theme,
      settings: base.settings,
      scoring: base.scoring,
      formSnapshot: base.formSnapshot ?? null,
    },
  };
};

/**
 * Só `type:"single"` — forms `event` persistem estrutura via Y.Doc (RDN de
 * Colaboração) e o frontend já restaura sozinho via transação Yjs; um
 * endpoint REST de restore não teria como aplicar a mudança nesse caminho.
 */
export const restoreFormVersionService = async (
  formId: string,
  versionId: string,
  actorId?: string | null,
) => {
  const form = await FormService.getFormByIdService(formId);
  if (form.type !== "single") {
    throw new BadRequestError("Restauração de versão só é suportada para formulários individuais.");
  }

  const version = await getFormVersionByIdService(formId, versionId);
  return FormService.updateFormService(
    formId,
    {
      title: version.snapshot.title,
      sections: version.snapshot.sections as unknown as Record<string, unknown>[],
      header: version.snapshot.header,
      theme: version.snapshot.theme,
      settings: version.snapshot.settings,
      scoring: version.snapshot.scoring,
      // Sem isso, `Form.formSnapshot` nunca voltava a apontar pro asset da
      // versão restaurada — ficava preso no snapshot da versão anterior ao
      // restore (inclusive uma já excluída), tanto no dado exibido
      // (FormOverviewPage, "Continuando de onde parou") quanto na contagem
      // de referência do asset (nunca decrementada do lado do Form).
      formSnapshot: version.snapshot.formSnapshot ?? null,
    },
    actorId ?? undefined,
  );
};

/** Decrementa-então-apaga (nunca o contrário): se o decremento falhar, a versão continua existindo em vez de vazar a referência do asset. */
export const deleteFormVersionService = async (formId: string, versionId: string): Promise<void> => {
  const found: any = await FormVersionRepository.findById(formId, versionId);
  if (!found) throw new NotFoundError("Versão não encontrada.");

  await AssetService.decrementRefs(
    extractImageIdsFromDocument({
      sections: found.sections as IFormSection[] | undefined,
      header: found.header as IFormHeader | undefined,
      formSnapshot: found.formSnapshot,
    }),
  );

  await FormVersionRepository.deleteById(formId, versionId);
};

/** "Limpar histórico" — apaga todas as versões do form, sem reter nenhuma. Mesma ordem decrementa-então-apaga do delete individual. */
export const clearFormVersionsService = async (formId: string): Promise<void> => {
  const versions = await FormVersionRepository.findAll(formId);
  if (versions.length === 0) return;

  await Promise.all(
    versions.map((version: any) =>
      AssetService.decrementRefs(
        extractImageIdsFromDocument({
          sections: version.sections as IFormSection[] | undefined,
          header: version.header as IFormHeader | undefined,
          formSnapshot: version.formSnapshot,
        }),
      ),
    ),
  );

  await FormVersionRepository.deleteAll(formId);
};

export const FormVersionService = {
  createFormVersionService,
  listFormVersionsService,
  getFormVersionByIdService,
  restoreFormVersionService,
  deleteFormVersionService,
  clearFormVersionsService,
};
