import { IFormSection } from "@domains/forms/models/form.model.types";

/**
 * Tipos brutos da Google Forms API (v1, método `forms.get`) — só os campos
 * usados pelo mapeamento. Loose de propósito:
 * a API pode expor campos extras que não nos interessam aqui.
 */
export interface GoogleFormRawOption {
  value: string;
  isOther?: boolean;
}

export interface GoogleFormRawImage {
  contentUri?: string;
  altText?: string;
}

export interface GoogleFormRawGrading {
  pointValue?: number;
}

export interface GoogleFormRawChoiceQuestion {
  type: "RADIO" | "CHECKBOX" | "DROP_DOWN";
  options: GoogleFormRawOption[];
}

export interface GoogleFormRawScaleQuestion {
  low: number;
  high: number;
  lowLabel?: string;
  highLabel?: string;
}

export interface GoogleFormRawTextQuestion {
  paragraph?: boolean;
}

export interface GoogleFormRawFileUploadQuestion {
  types?: string[];
  maxFiles?: number;
  // int64 vem como string na Forms API — convertido pra MB no mapeamento.
  maxFileSize?: string;
}

export interface GoogleFormRawRowQuestion {
  title: string;
}

export interface GoogleFormRawQuestion {
  questionId: string;
  required?: boolean;
  grading?: GoogleFormRawGrading;
  choiceQuestion?: GoogleFormRawChoiceQuestion;
  textQuestion?: GoogleFormRawTextQuestion;
  scaleQuestion?: GoogleFormRawScaleQuestion;
  dateQuestion?: Record<string, unknown>;
  timeQuestion?: Record<string, unknown>;
  fileUploadQuestion?: GoogleFormRawFileUploadQuestion;
  rowQuestion?: GoogleFormRawRowQuestion;
  // Não documentado na API pública no momento em que este mapeamento foi
  // escrito — mapeado se a Forms API vier a expor o tipo no futuro.
  ratingQuestion?: { ratingScaleLevel?: number };
}

export interface GoogleFormRawQuestionItem {
  question: GoogleFormRawQuestion;
}

export interface GoogleFormRawQuestionGroupItem {
  questions: GoogleFormRawQuestion[];
  grid?: {
    columns: GoogleFormRawChoiceQuestion;
  };
}

export interface GoogleFormRawItem {
  itemId: string;
  title?: string;
  description?: string;
  questionItem?: GoogleFormRawQuestionItem;
  questionGroupItem?: GoogleFormRawQuestionGroupItem;
  pageBreakItem?: Record<string, unknown>;
  textItem?: Record<string, unknown>;
  imageItem?: { image: GoogleFormRawImage };
}

export interface GoogleFormRawInfo {
  title?: string;
  description?: string;
}

export interface GoogleFormRaw {
  formId: string;
  info?: GoogleFormRawInfo;
  items?: GoogleFormRawItem[];
}

/**
 * Resultado da importação — formato compatível com `Form` (sections/content
 * no mesmo shape de `form.model.types`), mas efêmero: nunca persistido aqui,
 * sem `id`/`type`/`ownerId`. Alimenta só o pipeline de seleção do frontend.
 */
export interface GoogleFormImportResult {
  title: string;
  description?: string;
  sections: IFormSection[];
}

/**
 * Tipos de saída pra Google Forms API v1 (`forms.create` +
 * `forms.batchUpdate`) — só os campos usados pelo mapeamento inverso
 *. Loose de
 * propósito, mesmo espírito de `GoogleFormRaw*`.
 */
export interface GoogleFormsOutChoiceOption {
  value: string;
  isOther?: boolean;
}

export interface GoogleFormsOutQuestion {
  required?: boolean;
  textQuestion?: { paragraph?: boolean };
  choiceQuestion?: {
    type: "RADIO" | "CHECKBOX" | "DROP_DOWN";
    options: GoogleFormsOutChoiceOption[];
  };
  scaleQuestion?: { low: number; high: number; lowLabel?: string; highLabel?: string };
  dateQuestion?: Record<string, never>;
  timeQuestion?: Record<string, never>;
}

export interface GoogleFormsOutItem {
  title?: string;
  description?: string;
  pageBreakItem?: Record<string, never>;
  textItem?: Record<string, never>;
  imageItem?: { image: { sourceUri: string; altText?: string } };
  questionItem?: { question: GoogleFormsOutQuestion };
  questionGroupItem?: {
    questions: { rowQuestion: { title: string } }[];
    grid: { columns: { type: "RADIO" | "CHECKBOX"; options: { value: string }[] } };
  };
}

export interface GoogleFormsCreateItemRequest {
  createItem: { item: GoogleFormsOutItem; location: { index: number } };
}

export interface GoogleFormsUpdateFormInfoRequest {
  updateFormInfo: { info: { title?: string; description?: string }; updateMask: string };
}

export type GoogleFormsBatchUpdateRequest =
  | GoogleFormsCreateItemRequest
  | GoogleFormsUpdateFormInfoRequest;

/** Resultado do mapeamento Form → Google Forms — nunca aborta a exportação:
 * tipos sem equivalente direto viram fallback com uma entrada em `warnings`.
 * `title`/`description` são o cabeçalho visível pros respondentes (vem de
 * `form.header`, com fallback pro título/descrição reais do form);
 * `documentTitle` é o nome do documento no Drive/aba do navegador (sempre o
 * título REAL do form do app — nunca o do header). */
export interface GoogleFormExportPlan {
  title: string;
  description?: string;
  documentTitle: string;
  requests: GoogleFormsBatchUpdateRequest[];
  warnings: string[];
  /** URL pública do banner do app, se houver — mesmo quando ele não entra no form. */
  bannerUrl?: string;
}

/** Resultado por form de um lote de importação-como-rascunho (nunca aborta o lote inteiro). */
export interface GoogleFormImportDraftResult {
  googleFormId: string;
  title: string;
  success: boolean;
  /** Id do rascunho criado (só quando `success`). */
  formId?: string;
  warnings?: string[];
  error?: string;
}

/** Resultado por form de um lote de exportação (nunca aborta o lote inteiro). */
export interface GoogleFormExportResult {
  formId: string;
  title: string;
  success: boolean;
  editUri?: string;
  responderUri?: string;
  warnings?: string[];
  /** Banner do app pra o usuário baixar e pôr como cabeçalho (a API não permite). */
  bannerUrl?: string;
  error?: string;
}
