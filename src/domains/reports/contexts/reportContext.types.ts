import { IReport, IReportAppearance, ReportContext, ReportDocument, ReportGenerationOrigin, ReportType } from "@domains/reports/models/report.model.types";
import { ReportSection } from "../documents/reportDocument.types";
import { GenerateReportInput } from "../dtos/generateReport.dto";

/** A origem resolvida a partir dos filtros (o evento ou a apresentação). */
export interface ReportOrigin {
    id: string;
    name: string;
}

export interface ReportAuthorizeParams {
    origin: ReportOrigin;
    input: GenerateReportInput;
    requesterUid: string;
    isAdmin: boolean;
    trigger: ReportGenerationOrigin;
}

/** Ajustes que a permissão impõe ao pedido (geração restrita do avaliador: sempre efêmera). */
export interface ReportAuthorization {
    persist: boolean;
    restrictedSelfService: boolean;
}

/** Default da origem (`null` em qualquer campo = sem valor; `showLogo: null` herda o padrão global). */
export type ReportAppearanceDefault = { [K in "primaryColor" | "logoImageId" | "logoUrl" | "showLogo"]?: IReportAppearance[K] | null };

export type ReportAggregator = (report: ReportDocument) => Promise<ReportSection[]>;

/**
 * Tudo que muda entre relatório de evento e de apresentação. O serviço de geração e a agregação só despacham por
 * aqui — nenhum `if (context === …)` fora dos adaptadores.
 */
export interface ReportContextAdapter {
    context: ReportContext;
    /** Campo do relatório (e do filtro) que guarda a origem. */
    originKey: "eventId" | "presentationId";
    /** Campo da avaliação que aponta a origem. */
    evaluationOriginKey: "eventId" | "presentationId";
    /** Origem do projeto (`null` = projeto não existe) e o nome dele. */
    findProject: (projectId: string) => Promise<{ originId: string; name: string } | null>;
    /** Carrega a origem (404 se não existir). */
    loadOrigin: (originId: string) => Promise<ReportOrigin>;
    /** Permissão (403) e gate de status (409). */
    authorize: (params: ReportAuthorizeParams) => Promise<ReportAuthorization>;
    /** Gestão dos relatórios da origem (ver, listar, baixar) — mesma régua de quem pode gerar. Admin é checado antes. */
    canManageReports: (originId: string, requesterUid: string) => Promise<boolean>;
    /** Aparência padrão da origem (`null` = só o padrão global). Resolvida pelo worker, campo a campo. */
    defaultAppearance: (originId: string) => Promise<ReportAppearanceDefault | null>;
    /** A disciplina do filtro precisa ser desta origem. */
    disciplineBelongs: (originId: string, disciplineId: string) => Promise<boolean>;
    /** Campos de origem gravados no relatório (denormalizados para a listagem). */
    originFields: (origin: ReportOrigin) => Partial<IReport>;
    /** Nome da origem gravado no relatório — subtítulo do documento. */
    originNameOf: (report: ReportDocument) => string | null;
    aggregators: Partial<Record<ReportType, ReportAggregator>>;
}
