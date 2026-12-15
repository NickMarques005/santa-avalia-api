import { v4 as uuidv4 } from "uuid";
import {
  FormQuestionType,
  IChoiceOptionItem,
  IFormContent,
  IFormQuestion,
  IFormSection,
  IQuestionWeight,
} from "@domains/forms/models/form.model.types";
import {
  GoogleFormExportPlan,
  GoogleFormImportResult,
  GoogleFormRaw,
  GoogleFormRawGrading,
  GoogleFormRawItem,
  GoogleFormRawOption,
  GoogleFormsBatchUpdateRequest,
  GoogleFormsOutChoiceOption,
  GoogleFormsOutItem,
  GoogleFormsOutQuestion,
} from "../types/googleFormsIntegration.local.types";

/**
 * Google Forms → Santa Avalia. Tipo de item
 * sem mapeamento suportado nunca derruba a importação inteira — vira um
 * content genérico (`title-description`) com o que houver de título/texto, e
 * o restante do form segue normalmente.
 */
export function mapGoogleFormToForm(raw: GoogleFormRaw): GoogleFormImportResult {
  const title = raw.info?.title?.trim() || "Formulário importado";
  const description = raw.info?.description;

  const sections: IFormSection[] = [];
  let sectionOrder = 0;
  let contentOrder = 0;
  // Itens antes do 1º pageBreakItem formam a seção implícita inicial.
  let currentSection: IFormSection = { id: uuidv4(), order: sectionOrder++, content: [] };

  for (const item of raw.items ?? []) {
    if (item.pageBreakItem) {
      sections.push(currentSection);
      currentSection = {
        id: item.itemId,
        title: item.title,
        description: item.description,
        order: sectionOrder++,
        content: [],
      };
      contentOrder = 0;
      continue;
    }

    const content = mapItemToContent(item, contentOrder);
    if (content) {
      currentSection.content.push(content);
      contentOrder++;
    }
  }
  sections.push(currentSection);

  return { title, description, sections };
}

function mapItemToContent(item: GoogleFormRawItem, order: number): IFormContent | null {
  if (item.questionItem?.question) {
    return mapQuestionItem(item, order) ?? genericFallback(item, order);
  }
  if (item.questionGroupItem) {
    return mapQuestionGroupItem(item, order) ?? genericFallback(item, order);
  }
  if (item.imageItem) {
    const contentUri = item.imageItem.image?.contentUri;
    if (!contentUri) return genericFallback(item, order);
    return {
      id: item.itemId,
      order,
      type: "image",
      title: item.title,
      description: item.description,
      image: { url: contentUri, alignment: "center", alt: item.imageItem.image?.altText },
      activeFeatures: [],
    };
  }
  if (item.textItem) {
    return {
      id: item.itemId,
      order,
      type: "title-description",
      title: item.title ?? "",
      description: item.description,
      activeFeatures: [],
    };
  }
  // videoItem ou qualquer tipo futuro ainda não mapeado.
  return genericFallback(item, order);
}

function genericFallback(item: GoogleFormRawItem, order: number): IFormContent | null {
  if (!item.title && !item.description) return null;
  return {
    id: item.itemId,
    order,
    type: "title-description",
    title: item.title || "Conteúdo não suportado",
    description: item.description,
    activeFeatures: [],
  };
}

function mapQuestionItem(item: GoogleFormRawItem, order: number): IFormContent | null {
  const q = item.questionItem?.question;
  if (!q) return null;

  const base = {
    id: item.itemId,
    order,
    type: "question" as const,
    question: item.title ?? "",
    description: item.description,
    isRequired: q.required,
    activeFeatures: [],
    weight: mapGrading(q.grading),
  };

  if (q.textQuestion) {
    return { ...base, questionType: q.textQuestion.paragraph ? "long_text" : "short_text" };
  }
  if (q.choiceQuestion) {
    const { options, optionsConfig } = mapChoiceOptions(q.choiceQuestion.options);
    const questionType: FormQuestionType =
      q.choiceQuestion.type === "RADIO" ? "multiple_choice" : q.choiceQuestion.type === "CHECKBOX" ? "checkboxes" : "dropdown";
    return { ...base, questionType, options, optionsConfig };
  }
  if (q.scaleQuestion) {
    return {
      ...base,
      questionType: "linear_scale",
      min: q.scaleQuestion.low,
      max: q.scaleQuestion.high,
      scale: { minLabel: q.scaleQuestion.lowLabel, maxLabel: q.scaleQuestion.highLabel },
    };
  }
  if (q.ratingQuestion) {
    return { ...base, questionType: "rating", max: q.ratingQuestion.ratingScaleLevel };
  }
  if (q.dateQuestion) {
    return { ...base, questionType: "date" };
  }
  if (q.timeQuestion) {
    return { ...base, questionType: "time" };
  }
  if (q.fileUploadQuestion) {
    return {
      ...base,
      questionType: "file_upload",
      fileConfig: {
        maxFiles: q.fileUploadQuestion.maxFiles ?? 1,
        allowedTypes: q.fileUploadQuestion.types ?? [],
        maxSizeMB: q.fileUploadQuestion.maxFileSize ? Math.round(Number(q.fileUploadQuestion.maxFileSize) / (1024 * 1024)) : 10,
      },
    };
  }

  // Tipo de pergunta sem mapeamento suportado — cai pro fallback genérico.
  return null;
}

function mapQuestionGroupItem(item: GoogleFormRawItem, order: number): IFormContent | null {
  const group = item.questionGroupItem;
  const grid = group?.grid;
  if (!group || !grid) return null;

  const rows = (group.questions ?? []).map((q) => q.rowQuestion?.title ?? "");
  const cols = (grid.columns?.options ?? []).map((o) => o.value);
  const questionType: FormQuestionType = grid.columns?.type === "CHECKBOX" ? "checkbox_grid" : "multiple_choice_grid";

  return {
    id: item.itemId,
    order,
    type: "question",
    questionType,
    question: item.title ?? "",
    description: item.description,
    grid: { rows, cols },
    activeFeatures: [],
  };
}

/**
 * `question.grading.pointValue` (modo quiz) é a única aproximação de nota
 * possível vinda do Google — não é rubrica. O schema não tem um campo livre
 * de "valor bruto", então `pointValue` vira `maxPoints` (analogia mais
 * próxima), com `scoringType: "manual"` porque não há revisão automática
 * equivalente à correção de quiz do Google neste modelo.
 */
function mapGrading(grading?: GoogleFormRawGrading): IQuestionWeight | undefined {
  if (!grading || typeof grading.pointValue !== "number") return undefined;
  return { enabled: true, percentage: 0, maxPoints: grading.pointValue, scoringType: "manual" };
}

/**
 * Santa Avalia → Google Forms.
 * Mesmo princípio tolerante do mapeamento inverso: tipo/config sem
 * equivalente direto na Forms API nunca aborta a exportação — vira o
 * fallback mais próximo (geralmente `textQuestion`), com uma entrada em
 * `warnings` explicando a simplificação pro usuário confirmar antes de
 * enviar.
 */
export function mapFormToGoogleForm(form: {
  title: string;
  description?: string;
  sections: IFormSection[];
  header?: { title?: string; description?: string; bannerUrl?: string };
}, options: { includeBanner?: boolean } = {}): GoogleFormExportPlan {
  const { includeBanner = true } = options;
  // Tema/cor nunca sai da API (nenhum request de batchUpdate cobre
  // aparência — só updateFormInfo/updateSettings/createItem/moveItem/
  // deleteItem/updateItem). O banner é a única aproximação possível: sem
  // campo de "capa" na API (confirmado na doc oficial — `Form`/`Info`/
  // `FormSettings` não têm nenhum campo de imagem/tema), ele entra como o 1º
  // imageItem do form, exigindo uma URL pública (mesma regra de
  // `mapContentToItem` pra imagens de conteúdo).
  const warnings: string[] = [
    "Cor do tema do formulário não é suportada pela API do Google Forms — o formulário será criado com o tema padrão",
  ];
  const requests: GoogleFormsBatchUpdateRequest[] = [];
  let index = 0;

  // `title`/`description` aqui são o que os respondentes veem no topo do
  // form — isso é o CARD do header (`form.header.title`/`.description`),
  // igual ao que aparece no header/banner do canvas do app, não o nome real
  // do form. `documentTitle` (nome no Drive/aba do navegador) é sempre o
  // título real do form (`form.title`) — só é aceito por `forms.create` (é
  // "output only" em qualquer update posterior), por isso vai separado no
  // plano em vez de virar um request de `updateFormInfo`.
  const visibleTitle = form.header?.title?.trim() || form.title;
  const visibleDescription = form.header?.description ?? form.description;

  // `forms.create` só copia `info.title`/`info.documentTitle` — na prática o
  // título visível pros respondentes só "pega" de forma confiável quando
  // também é setado aqui via `updateFormInfo` logo em seguida.
  const infoUpdateMask = visibleDescription ? "title,description" : "title";
  requests.push({
    updateFormInfo: {
      info: { title: visibleTitle, ...(visibleDescription && { description: visibleDescription }) },
      updateMask: infoUpdateMask,
    },
  });

  // Com `includeBanner: false` o usuário põe o banner à mão como cabeçalho
  // (Personalizar tema) — a URL pública volta no plano de qualquer jeito, pro
  // front oferecer o download.
  const bannerUrl = form.header?.bannerUrl;
  const publicBannerUrl = bannerUrl?.startsWith("https://") ? bannerUrl : undefined;
  if (bannerUrl && includeBanner) {
    if (publicBannerUrl) {
      requests.push({
        createItem: {
          item: { imageItem: { image: { sourceUri: bannerUrl } } },
          location: { index: index++ },
        },
      });
    } else {
      warnings.push("Banner do formulário sem URL pública — não foi possível incluí-lo no Google Forms");
    }
  }

  const sortedSections = [...form.sections].sort((a, b) => a.order - b.order);
  sortedSections.forEach((section, sectionIdx) => {
    // 1ª seção nunca leva pageBreakItem — ela já é a página inicial do form.
    if (sectionIdx > 0) {
      requests.push({
        createItem: {
          item: { title: section.title, description: section.description, pageBreakItem: {} },
          location: { index: index++ },
        },
      });
    }

    const sortedContent = [...section.content].sort((a, b) => a.order - b.order);
    for (const content of sortedContent) {
      const item = mapContentToItem(content, warnings);
      if (!item) continue;
      requests.push({ createItem: { item, location: { index: index++ } } });
    }
  });

  return {
    title: visibleTitle,
    description: visibleDescription,
    documentTitle: form.title,
    requests,
    warnings,
    bannerUrl: publicBannerUrl,
  };
}

function mapContentToItem(content: IFormContent, warnings: string[]): GoogleFormsOutItem | null {
  if (content.type === "title-description") {
    return { title: content.title, description: content.description, textItem: {} };
  }
  if (content.type === "image") {
    if (!content.image?.url || !content.image.url.startsWith("https://")) {
      warnings.push(
        `Imagem "${content.title || "sem título"}" sem URL pública — convertida em texto`
      );
      return { title: content.title || "Imagem", description: content.description, textItem: {} };
    }
    return {
      title: content.title,
      description: content.description,
      imageItem: { image: { sourceUri: content.image.url, altText: content.image.alt } },
    };
  }
  if (content.type === "video") {
    // O vídeo fica privado no R2 (URL assinada, não pública): o Google Forms não tem como buscá-lo.
    warnings.push(`Vídeo "${content.title || "sem título"}" não é suportado na exportação — convertido em texto`);
    return { title: content.title || "Vídeo", description: content.description, textItem: {} };
  }
  return mapQuestionToItem(content, warnings);
}

function mapQuestionToItem(q: IFormQuestion, warnings: string[]): GoogleFormsOutItem {
  const base: GoogleFormsOutItem = { title: q.question, description: q.description };
  const required = q.isRequired;

  if (q.weight?.enabled) {
    warnings.push(
      `Pontuação da pergunta "${q.question}" não é suportada pela API do Google Forms — exportada sem pontuação`
    );
  }

  switch (q.questionType) {
    case "short_text":
      return { ...base, questionItem: { question: { required, textQuestion: { paragraph: false } } } };
    case "long_text":
      return { ...base, questionItem: { question: { required, textQuestion: { paragraph: true } } } };
    case "email":
    case "number":
      warnings.push(
        `Pergunta "${q.question}" (${q.questionType === "email" ? "e-mail" : "número"}) convertida em texto — Google Forms não tem esse tipo de validação via API`
      );
      return { ...base, questionItem: { question: { required, textQuestion: { paragraph: false } } } };
    case "multiple_choice":
    case "checkboxes":
    case "dropdown":
      return { ...base, questionItem: { question: { required, choiceQuestion: mapChoiceQuestionOut(q) } } };
    case "linear_scale": {
      const scale = (q.scale ?? {}) as { min?: number; max?: number; minLabel?: string; maxLabel?: string };
      return {
        ...base,
        questionItem: {
          question: {
            required,
            scaleQuestion: {
              low: scale.min ?? 1,
              high: scale.max ?? 5,
              lowLabel: scale.minLabel,
              highLabel: scale.maxLabel,
            },
          },
        },
      };
    }
    case "rating": {
      const scale = (q.scale ?? {}) as { max?: number };
      warnings.push(
        `Pergunta "${q.question}" (avaliação por estrelas) convertida em escala linear — a API do Google Forms não tem um tipo de avaliação equivalente`
      );
      return {
        ...base,
        questionItem: { question: { required, scaleQuestion: { low: 1, high: scale.max ?? 5 } } },
      };
    }
    case "date":
      return { ...base, questionItem: { question: { required, dateQuestion: {} } } };
    case "time":
      return { ...base, questionItem: { question: { required, timeQuestion: {} } } };
    case "multiple_choice_grid":
    case "checkbox_grid":
      return { ...base, questionGroupItem: mapGridQuestionOut(q) };
    case "signature":
      warnings.push(
        `Pergunta "${q.question}" (assinatura) não é suportada pelo Google Forms — convertida em texto`
      );
      return { ...base, questionItem: { question: { required, textQuestion: { paragraph: false } } } };
    case "file_upload":
      warnings.push(
        `Pergunta "${q.question}" (upload de arquivo) não pode ser criada pela API do Google Forms — convertida em texto`
      );
      return { ...base, questionItem: { question: { required, textQuestion: { paragraph: false } } } };
    default:
      warnings.push(`Tipo de pergunta "${q.questionType}" não suportado — convertida em texto`);
      return { ...base, questionItem: { question: { required, textQuestion: {} } } };
  }
}

function mapChoiceQuestionOut(q: IFormQuestion): NonNullable<GoogleFormsOutQuestion["choiceQuestion"]> {
  const type = q.questionType === "multiple_choice" ? "RADIO" : q.questionType === "checkboxes" ? "CHECKBOX" : "DROP_DOWN";
  const options: GoogleFormsOutChoiceOption[] = (q.options ?? []).map((o) => ({ value: o.label }));
  if (q.optionsConfig?.allowOther) options.push({ value: "", isOther: true });
  return { type, options };
}

function mapGridQuestionOut(q: IFormQuestion): NonNullable<GoogleFormsOutItem["questionGroupItem"]> {
  const grid = q.grid ?? { rows: [], cols: [] };
  return {
    questions: grid.rows.map((row) => ({ rowQuestion: { title: row } })),
    grid: {
      columns: {
        type: q.questionType === "checkbox_grid" ? "CHECKBOX" : "RADIO",
        options: grid.cols.map((c) => ({ value: c })),
      },
    },
  };
}

function mapChoiceOptions(rawOptions: GoogleFormRawOption[] = []): {
  options: IChoiceOptionItem[];
  optionsConfig?: { allowOther: boolean };
} {
  const options: IChoiceOptionItem[] = [];
  let allowOther = false;

  for (const opt of rawOptions) {
    if (opt.isOther) {
      allowOther = true;
      continue;
    }
    options.push({ id: uuidv4(), label: opt.value });
  }

  return { options, optionsConfig: allowOther ? { allowOther: true } : undefined };
}
