/** Raiz de tudo que o app grava no bucket. O painel só enxerga e mexe aqui dentro. */
export const STORAGE_ROOT = "santaavalia/";

export const TEMP_PREFIX = `${STORAGE_ROOT}temp/`;

/** Arquivo recém-enviado pode ainda estar a caminho de ser referenciado (temp → definitivo): não é órfão antes disto. */
export const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;

export const OVERVIEW_CACHE_MS = 5 * 60 * 1000;
export const ORPHAN_CACHE_MS = 10 * 60 * 1000;

export const MAX_DELETE_KEYS = 200;
export const MAX_LIST_LIMIT = 100;

export const SIGNED_URL_TTL_SECONDS = 120;

/** Coleções que nunca contam como "referência" a um arquivo (o próprio registro de uso/log). */
export const REFERENCE_SCAN_IGNORED_COLLECTIONS = new Set(["applogs", "assets"]);

/**
 * Grupos exibidos no painel. O prefixo MAIS LONGO que casar vence; o que não casar cai em "Outros".
 * Novo contexto de upload em `storagePaths.types.ts` aparece sozinho em "Outros" até ganhar um grupo aqui.
 */
export const STORAGE_GROUPS: { key: string; label: string; description: string; prefix: string }[] = [
  { key: "profile", label: "Fotos de perfil", description: "Avatares dos usuários", prefix: `${STORAGE_ROOT}profile/` },
  { key: "events", label: "Imagens de eventos", description: "Capas e imagens dos eventos", prefix: `${STORAGE_ROOT}events/` },
  { key: "disciplines", label: "Disciplinas", description: "Imagens das disciplinas", prefix: `${STORAGE_ROOT}disciplines/` },
  { key: "projects", label: "Projetos", description: "Imagens de projetos e integrantes", prefix: `${STORAGE_ROOT}projects/` },
  { key: "academic-responsibles", label: "Responsáveis acadêmicos", description: "Fotos dos responsáveis", prefix: `${STORAGE_ROOT}academic-responsibles/` },
  { key: "form-images", label: "Imagens de formulários", description: "Banners, imagens internas e de referência", prefix: `${STORAGE_ROOT}forms/` },
  { key: "form-videos", label: "Vídeos de formulários", description: "Blocos de vídeo (privados)", prefix: `${STORAGE_ROOT}forms/videos/` },
  { key: "form-screenshots", label: "Miniaturas de formulários", description: "Capturas geradas pelo builder", prefix: `${STORAGE_ROOT}forms/screenshots/` },
  { key: "report-logos", label: "Logos de relatórios", description: "Logos enviados para os relatórios", prefix: `${STORAGE_ROOT}reports/logos/` },
  { key: "reports", label: "Relatórios gerados", description: "PDF, Word, Excel e CSV (privados)", prefix: `${STORAGE_ROOT}reports/` },
  { key: "attachments", label: "Anexos de avaliações", description: "Arquivos enviados nas respostas (privados)", prefix: `${STORAGE_ROOT}evaluations/` },
  { key: "temp", label: "Temporários", description: "Uploads ainda não confirmados (limpos após 24 h)", prefix: TEMP_PREFIX },
];

export const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "gif", "avif"]);
export const VIDEO_EXTENSIONS = new Set(["mp4", "mov", "webm"]);
export const DOCUMENT_EXTENSIONS = new Set(["pdf", "doc", "docx", "xls", "xlsx", "csv", "txt", "json"]);

export const FILE_LIST_SORTS = ["recent", "oldest", "largest", "smallest", "name"] as const;
export const FILE_KINDS = ["image", "document", "video", "other"] as const;
export const DEFAULT_FILE_LIST_LIMIT = 25;

/** Áreas privadas: nunca passam pelo CDN de imagens, só por URL assinada. */
export const PRIVATE_PREFIXES = [`${STORAGE_ROOT}evaluations/`, `${STORAGE_ROOT}forms/videos/`, `${STORAGE_ROOT}reports/`];

/** "Onde é usado": nome amigável da coleção que cita o arquivo (coleções fora da lista aparecem com o nome cru). */
export const USAGE_SOURCE_LABELS: Record<string, string> = {
  academic_events: "Evento",
  forms: "Formulário",
  users: "Usuário",
  presentationprojects: "Projeto",
  disciplines: "Disciplina",
  reports: "Relatório",
  evaluations: "Avaliação",
  project_results: "Resultado de projeto",
  tasks: "Tarefa",
  event_activities: "Atividade",
};
export const MAX_FILE_USAGES = 5;
