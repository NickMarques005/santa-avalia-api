import mongoose from "mongoose";
import { GetObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { ENV } from "../../../config/environment";
import { r2Client } from "@resources/storage/config/r2Client.config";
import { objectStorageService } from "@resources/storage/services/objectStorage.service";
import { AssetModel } from "@domains/assets/models/asset.model";
import { BadRequestError } from "@utils/errors";
import {
  DEFAULT_FILE_LIST_LIMIT,
  DOCUMENT_EXTENSIONS,
  FILE_LIST_SORTS,
  IMAGE_EXTENSIONS,
  MAX_DELETE_KEYS,
  MAX_FILE_USAGES,
  MAX_LIST_LIMIT,
  ORPHAN_CACHE_MS,
  ORPHAN_GRACE_MS,
  OVERVIEW_CACHE_MS,
  PRIVATE_PREFIXES,
  REFERENCE_SCAN_IGNORED_COLLECTIONS,
  SIGNED_URL_TTL_SECONDS,
  STORAGE_GROUPS,
  STORAGE_ROOT,
  TEMP_PREFIX,
  USAGE_SOURCE_LABELS,
  VIDEO_EXTENSIONS,
} from "../constants/adminStorage.constants";

const bucket = () => process.env.R2_BUCKET_NAME!;

export interface StorageFileItem {
  key: string;
  name: string;
  sizeBytes: number;
  lastModified: string;
  isImage: boolean;
  /** Miniatura do CDN de imagens; `null` para arquivos privados ou que não são imagem. */
  thumbnailUrl: string | null;
  /** Versão maior da imagem (cards em grade e painel de detalhes); `null` quando não há miniatura. */
  previewUrl: string | null;
}

export interface StorageGroupUsage {
  key: string;
  label: string;
  description: string;
  prefix: string;
  objects: number;
  bytes: number;
}

export interface StorageOverview {
  generatedAt: string;
  totalBytes: number;
  totalObjects: number;
  limitBytes: number | null;
  groups: StorageGroupUsage[];
  largestFiles: StorageFileItem[];
}

export interface OrphanScan {
  generatedAt: string;
  totalObjects: number;
  totalBytes: number;
  /** Quantos documentos do banco foram lidos para conferir as referências. */
  scannedDocuments: number;
  items: StorageFileItem[];
}

export type StorageFileKind = "image" | "document" | "video" | "other";

/** Item da lista plana: o arquivo + de onde vem, que tipo é e se algum registro ainda o usa. */
export interface StorageListItem extends StorageFileItem {
  groupKey: string;
  groupLabel: string;
  kind: StorageFileKind;
  inUse: boolean;
}

export interface StorageFolderItem {
  prefix: string;
  name: string;
  /** Arquivos dentro da pasta, contando as subpastas. */
  objects: number;
  bytes: number;
}

export interface StorageFileUsage {
  /** Tipo do registro que cita o arquivo (Formulário, Evento…). */
  source: string;
  title: string;
}

export interface StorageFilesQuery {
  page?: number;
  limit?: number;
  sort?: (typeof FILE_LIST_SORTS)[number];
  kind?: StorageFileKind;
  status?: "in_use" | "unused";
  group?: string;
}

export interface StorageBrowseQuery extends StorageFilesQuery {
  prefix?: string;
  /** Busca pelo nome do arquivo ou da subpasta, só dentro da pasta aberta. */
  q?: string;
}

const extensionOf = (key: string): string => key.split(".").pop()?.toLowerCase() ?? "";
const nameOf = (key: string): string => key.split("/").pop() ?? key;

const isPrivateKey = (key: string): boolean =>
  PRIVATE_PREFIXES.some((prefix) => key.startsWith(prefix)) && !key.startsWith(`${STORAGE_ROOT}reports/logos/`);

const toFileItem = (object: { key: string; size: number; lastModified: Date }): StorageFileItem => {
  const isImage = IMAGE_EXTENSIONS.has(extensionOf(object.key));
  const base = process.env.IMAGEKIT_URL_ENDPOINT?.replace(/\/+$/, "");
  const cdnUrl = isImage && base && !isPrivateKey(object.key) ? `${base}/${object.key}` : null;
  return {
    key: object.key,
    name: nameOf(object.key),
    sizeBytes: object.size,
    lastModified: object.lastModified.toISOString(),
    isImage,
    thumbnailUrl: cdnUrl && `${cdnUrl}?tr=w-96,h-96,c-at_max`,
    previewUrl: cdnUrl && `${cdnUrl}?tr=w-640,c-at_max`,
  };
};

// Mais específico primeiro: o grupo "Vídeos de formulários" vence "Imagens de formulários" para a mesma chave.
const GROUPS_BY_SPECIFICITY = [...STORAGE_GROUPS].sort((a, b) => b.prefix.length - a.prefix.length);
const OTHER_GROUP = { key: "other", label: "Outros", description: "Arquivos fora dos grupos conhecidos", prefix: "" };

const groupOf = (key: string) => GROUPS_BY_SPECIFICITY.find((group) => key.startsWith(group.prefix)) ?? OTHER_GROUP;

let overviewCache: { at: number; value: StorageOverview } | null = null;
// `keys` guarda TODOS os órfãos (o `value.items` é cortado em 500): a lista plana usa para marcar "sem uso".
let orphanCache: { at: number; value: OrphanScan; keys: Set<string> } | null = null;
let objectsCache: { at: number; value: { key: string; lastModified: Date; size: number }[] } | null = null;

const LARGEST_FILES = 10;
const OBJECTS_CACHE_MS = 60 * 1000;

const kindOf = (key: string): StorageFileKind => {
  const extension = extensionOf(key);
  if (IMAGE_EXTENSIONS.has(extension)) return "image";
  if (VIDEO_EXTENSIONS.has(extension)) return "video";
  if (DOCUMENT_EXTENSIONS.has(extension)) return "document";
  return "other";
};

const listObjects = async () => {
  if (objectsCache && Date.now() - objectsCache.at < OBJECTS_CACHE_MS) return objectsCache.value;
  const value = await objectStorageService.listByPrefix(STORAGE_ROOT);
  objectsCache = { at: Date.now(), value };
  return value;
};

const LIST_SORTERS = {
  recent: (a, b) => b.lastModified.getTime() - a.lastModified.getTime(),
  oldest: (a, b) => a.lastModified.getTime() - b.lastModified.getTime(),
  largest: (a, b) => b.size - a.size,
  smallest: (a, b) => a.size - b.size,
  name: (a, b) => nameOf(a.key).localeCompare(nameOf(b.key), "pt-BR"),
} satisfies Record<(typeof FILE_LIST_SORTS)[number], (a: { key: string; size: number; lastModified: Date }, b: { key: string; size: number; lastModified: Date }) => number>;

const toListItem = (object: { key: string; size: number; lastModified: Date }, orphanKeys: Set<string>): StorageListItem => {
  const group = groupOf(object.key);
  return { ...toFileItem(object), groupKey: group.key, groupLabel: group.label, kind: kindOf(object.key), inUse: !orphanKeys.has(object.key) };
};

const sortFiles = (items: StorageListItem[], sort: StorageFilesQuery["sort"] = "recent") =>
  [...items].sort((a, b) =>
    LIST_SORTERS[sort]({ key: a.key, size: a.sizeBytes, lastModified: new Date(a.lastModified) }, { key: b.key, size: b.sizeBytes, lastModified: new Date(b.lastModified) }),
  );

const paginate = <T>(items: T[], page: number | undefined, limit: number) => {
  const totalPages = Math.max(1, Math.ceil(items.length / limit));
  const current = Math.min(page ?? 1, totalPages);
  return { items: items.slice((current - 1) * limit, current * limit), page: current, pageSize: limit, totalPages };
};

const buildOverview = async (): Promise<StorageOverview> => {
  const objects = await objectStorageService.listByPrefix("");
  const usage = new Map<string, StorageGroupUsage>();
  for (const group of [...STORAGE_GROUPS, OTHER_GROUP]) usage.set(group.key, { ...group, objects: 0, bytes: 0 });

  let totalBytes = 0;
  for (const object of objects) {
    const entry = usage.get(groupOf(object.key).key)!;
    entry.objects += 1;
    entry.bytes += object.size;
    totalBytes += object.size;
  }

  const largest = [...objects].sort((a, b) => b.size - a.size).slice(0, LARGEST_FILES).map(toFileItem);
  return {
    generatedAt: new Date().toISOString(),
    totalBytes,
    totalObjects: objects.length,
    limitBytes: ENV.R2_STORAGE_LIMIT_MB > 0 ? ENV.R2_STORAGE_LIMIT_MB * 1024 * 1024 : null,
    // Grupo sobreposto (forms/ pai de forms/videos/): o pai não conta o que já aparece nos filhos mais específicos — o
    // `groupOf` já atribui cada objeto a UM grupo só, então não há contagem dupla.
    groups: [...usage.values()].filter((group) => group.objects > 0 || group.key !== "other"),
    largestFiles: largest,
  };
};

/**
 * Todo texto `santaavalia/...` que aparece em QUALQUER documento do banco (urls, imageId, chaves de relatório/anexo...).
 * Genérico de propósito: olha todas as coleções, então um campo ou contexto de upload novo é reconhecido sem manutenção.
 */
const REFERENCE_PATTERN = /santaavalia\/[A-Za-z0-9_\-./%]+/g;

async function* scanDocuments() {
  const db = mongoose.connection.db!;
  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  for (const { name } of collections) {
    if (name.startsWith("system.") || REFERENCE_SCAN_IGNORED_COLLECTIONS.has(name)) continue;
    for await (const doc of db.collection(name).find({}).batchSize(500)) yield { collection: name, doc, json: JSON.stringify(doc) };
  }
}

const collectReferencedKeys = async (): Promise<{ keys: Set<string>; documents: number }> => {
  const keys = new Set<string>();
  let documents = 0;

  for await (const { json } of scanDocuments()) {
    documents += 1;
    for (const match of json.matchAll(REFERENCE_PATTERN)) keys.add(match[0].replace(/[./]+$/, ""));
  }

  // Formulários guardam imagens com contagem de referência; contagem > 0 também protege (o documento pode estar só no Y.Doc).
  const tracked = await AssetModel.find({ reference_count: { $gt: 0 } }).select("public_id").lean().exec();
  tracked.forEach((asset) => keys.add(asset.public_id));

  return { keys, documents };
};

const isReferenced = (key: string, referenced: Set<string>): boolean => {
  if (referenced.has(key)) return true;
  // Relatórios guardam uma prévia ao lado (`<chave>.preview.json`): vale a referência do arquivo principal.
  return key.endsWith(".preview.json") && referenced.has(key.slice(0, -".preview.json".length));
};

const assertSafeKeys = (keys: string[]): void => {
  if (keys.length === 0) throw new BadRequestError("Nenhum arquivo informado.");
  if (keys.length > MAX_DELETE_KEYS) throw new BadRequestError(`Selecione no máximo ${MAX_DELETE_KEYS} arquivos por vez.`);
  for (const key of keys) {
    if (!key.startsWith(STORAGE_ROOT) || key.includes("..") || key.includes("//")) {
      throw new BadRequestError("Caminho de arquivo inválido.");
    }
  }
};

const loadOrphanScan = async (refresh = false) => {
  if (!refresh && orphanCache && Date.now() - orphanCache.at < ORPHAN_CACHE_MS) return orphanCache;

  const [objects, { keys: referenced, documents }] = await Promise.all([listObjects(), collectReferencedKeys()]);
  const cutoff = Date.now() - ORPHAN_GRACE_MS;

  // Temporários têm limpeza própria (job de 24 h); aqui só o que já deveria estar em uso.
  const orphans = objects
    .filter((object) => !object.key.startsWith(TEMP_PREFIX) && object.lastModified.getTime() < cutoff && !isReferenced(object.key, referenced))
    .sort((a, b) => b.size - a.size);

  const value: OrphanScan = {
    generatedAt: new Date().toISOString(),
    totalObjects: orphans.length,
    totalBytes: orphans.reduce((total, object) => total + object.size, 0),
    scannedDocuments: documents,
    items: orphans.slice(0, 500).map(toFileItem),
  };
  orphanCache = { at: Date.now(), value, keys: new Set(orphans.map((object) => object.key)) };
  return orphanCache;
};

export const adminStorageService = {
  async getOverview(refresh = false): Promise<StorageOverview> {
    if (!refresh && overviewCache && Date.now() - overviewCache.at < OVERVIEW_CACHE_MS) return overviewCache.value;
    const value = await buildOverview();
    overviewCache = { at: Date.now(), value };
    return value;
  },

  /**
   * Uma pasta por vez: subpastas (com total de arquivos/bytes, contando o que há abaixo) e os arquivos diretos,
   * com busca, tipo, status, ordenação e paginação. Sai da mesma listagem em cache da lista plana.
   */
  async browse(input: StorageBrowseQuery) {
    const prefix = input.prefix && input.prefix.startsWith(STORAGE_ROOT) && !input.prefix.includes("..") ? input.prefix : STORAGE_ROOT;
    const limit = input.limit ?? DEFAULT_FILE_LIST_LIMIT;
    const search = input.q?.trim().toLowerCase();
    const [objects, { keys: orphanKeys }] = await Promise.all([listObjects(), loadOrphanScan()]);

    const folders = new Map<string, StorageFolderItem>();
    const direct: StorageListItem[] = [];
    for (const object of objects) {
      if (!object.key.startsWith(prefix) || object.key === prefix || object.key.endsWith("/")) continue;
      const rest = object.key.slice(prefix.length);
      const slash = rest.indexOf("/");
      if (slash === -1) {
        direct.push(toListItem(object, orphanKeys));
        continue;
      }
      const name = rest.slice(0, slash);
      const folder = folders.get(name) ?? { prefix: `${prefix}${name}/`, name, objects: 0, bytes: 0 };
      folder.objects += 1;
      folder.bytes += object.size;
      folders.set(name, folder);
    }

    const files = sortFiles(
      direct.filter((item) => (!input.kind || item.kind === input.kind) && (!input.status || (input.status === "in_use") === item.inUse) && (!search || item.name.toLowerCase().includes(search))),
      input.sort,
    );
    const matchingFolders = [...folders.values()].filter((folder) => !search || folder.name.toLowerCase().includes(search)).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

    return { prefix, folders: matchingFolders, ...paginate(files, input.page, limit), total: files.length, totalBytes: files.reduce((sum, item) => sum + item.sizeBytes, 0) };
  },

  /** Quais registros do banco citam o arquivo (varre as coleções na hora; só roda para o arquivo aberto no painel). */
  async getUsages(key: string): Promise<{ total: number; items: StorageFileUsage[] }> {
    assertSafeKeys([key]);
    // A prévia de relatório vive ao lado do arquivo principal e é citada por ele.
    const needle = key.endsWith(".preview.json") ? key.slice(0, -".preview.json".length) : key;
    const items: StorageFileUsage[] = [];
    let total = 0;

    for await (const { collection, doc, json } of scanDocuments()) {
      if (!json.includes(needle)) continue;
      total += 1;
      if (items.length >= MAX_FILE_USAGES) continue;
      const title = [doc.title, doc.name, doc.displayName, doc.fullName].find((value): value is string => typeof value === "string" && value.trim() !== "");
      items.push({ source: USAGE_SOURCE_LABELS[collection] ?? collection, title: title ?? String(doc._id) });
    }

    // Imagens de formulário protegidas só pela contagem de referência (o documento pode estar apenas no Y.Doc).
    if (total === 0 && (await AssetModel.exists({ public_id: key, reference_count: { $gt: 0 } }))) {
      return { total: 1, items: [{ source: "Formulário", title: "Imagem inserida em um formulário" }] };
    }
    return { total, items };
  },

  async getSignedUrl(key: string): Promise<{ url: string; expiresInSeconds: number }> {
    assertSafeKeys([key]);
    const url = await getSignedUrl(r2Client, new GetObjectCommand({ Bucket: bucket(), Key: key }), { expiresIn: SIGNED_URL_TTL_SECONDS });
    return { url, expiresInSeconds: SIGNED_URL_TTL_SECONDS };
  },

  /** Varre o bucket e o banco: arquivos que nenhum documento cita e que já passaram da janela de graça. */
  async scanOrphans(refresh = false): Promise<OrphanScan> {
    return (await loadOrphanScan(refresh)).value;
  },

  /** Lista plana do bucket (visão geral → "Arquivos"): filtros por tipo/origem/status, ordenação e paginação. */
  async listFiles(input: StorageFilesQuery) {
    const [objects, { keys: orphanKeys }] = await Promise.all([listObjects(), loadOrphanScan()]);
    const limit = input.limit ?? DEFAULT_FILE_LIST_LIMIT;

    const filtered = objects
      .map((object) => toListItem(object, orphanKeys))
      .filter((item) => (!input.kind || item.kind === input.kind) && (!input.group || item.groupKey === input.group) && (!input.status || (input.status === "in_use") === item.inUse));
    const sorted = sortFiles(filtered, input.sort);

    return { ...paginate(sorted, input.page, limit), total: sorted.length, totalBytes: sorted.reduce((sum, item) => sum + item.sizeBytes, 0) };
  },

  /**
   * Apaga arquivos. Sempre reconfere o banco na hora: o que ainda estiver em uso é PULADO (a não ser com `force`),
   * então uma lista velha de órfãos nunca derruba uma imagem que voltou a ser usada.
   */
  async deleteFiles(keys: string[], force = false): Promise<{ deleted: string[]; skippedInUse: string[]; failed: string[] }> {
    assertSafeKeys(keys);
    const unique = [...new Set(keys)];

    const { keys: referenced } = await collectReferencedKeys();
    const skippedInUse = force ? [] : unique.filter((key) => isReferenced(key, referenced));
    const allowed = unique.filter((key) => !skippedInUse.includes(key));

    const result = await objectStorageService.deleteObjects(allowed);
    if (result.deleted.length > 0) {
      await AssetModel.deleteMany({ public_id: { $in: result.deleted } }).exec();
    }

    overviewCache = null;
    orphanCache = null;
    objectsCache = null;
    return { deleted: result.deleted, skippedInUse, failed: result.failed };
  },
};
