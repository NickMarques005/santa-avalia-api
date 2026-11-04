/** Logo embutida no cabeçalho do PDF e do Word (PNG ou JPEG já validado — ver `reportLogo.service`). */
export interface ReportLogo {
    data: Buffer;
    type: "png" | "jpg";
    width: number;
    height: number;
}

/**
 * Modelo de documento NEUTRO de formato (Fase 7, D7.2). Os construtores de seção (`blocks/*`) produzem isto a partir dos
 * dados já consolidados; os renderizadores (CSV/PDF/XLSX/Word) só o formatam. Regras:
 *  - rótulos já em PT-BR (nada de chave técnica como `totalProjects` no arquivo);
 *  - números CRUS (a formatação pt-BR é do renderizador: texto no PDF/Word, número real no XLSX/CSV);
 *  - ausência de dado é explícita (`note`), nunca uma tabela vazia muda nem "pendente".
 */

export type ReportCell = string | number | boolean | null;

/** Como o renderizador formata a célula. `score` = nota (até 2 casas), `percent` = 0–100, `date` = ISO → data/hora de Brasília. */
export type ReportValueKind = "text" | "integer" | "score" | "percent" | "date";

export interface ReportColumn {
    key: string;
    label: string;
    kind?: ReportValueKind;
    align?: "left" | "right" | "center";
    /** Largura relativa entre as colunas (default 1). */
    weight?: number;
}

export type ReportRow = Record<string, ReportCell>;

export interface ReportKeyValueEntry {
    label: string;
    value: ReportCell;
    kind?: ReportValueKind;
}

export interface ReportBarItem {
    label: string;
    value: number;
    /** Valor que enche a barra por inteiro (ex.: nota máxima). */
    max: number;
}

export interface ReportColumnChartBin {
    label: string;
    value: number;
}

export interface ReportScatterPoint {
    label: string;
    x: number;
    y: number;
}

export type ReportPart =
    /** Subtítulo dentro da seção (ex.: o nome do formulário numa seção que repete por formulário). */
    | { type: "heading"; text: string }
    | { type: "keyValue"; entries: ReportKeyValueEntry[] }
    | {
          type: "table";
          columns: ReportColumn[];
          rows: ReportRow[];
          /** Índices (de `rows`) pintados em destaque (subtotais, itens de atenção). */
          highlightRows?: number[];
          /** Índices (de `rows`) da linha de TOTAL: cor principal, negrito (nota final, média geral). */
          totalRows?: number[];
      }
    /** Texto corrido (ex.: os comentários dos avaliadores) — cada item é um parágrafo. */
    | { type: "paragraphs"; items: string[] }
    /** Aviso: `muted` = "Sem dados"/"Não se aplica"; `info` = observação sobre como ler a seção. */
    | { type: "note"; tone: "info" | "muted"; text: string }
    /** Gráficos (blocos `chart: true`) — o CSV os omite; o XLSX/Word os mostram como tabela + barra. */
    | { type: "barChart"; title?: string; items: ReportBarItem[]; valueKind: ReportValueKind }
    | { type: "columnChart"; title?: string; bins: ReportColumnChartBin[]; xLabel: string; yLabel: string }
    | { type: "scatterChart"; title?: string; points: ReportScatterPoint[]; xLabel: string; yLabel: string; xMax?: number; yMax?: number };

export const CHART_PART_TYPES = ["barChart", "columnChart", "scatterChart"] as const;

export const isChartPart = (part: ReportPart): boolean => (CHART_PART_TYPES as readonly string[]).includes(part.type);

export interface ReportSection {
    /** Id do bloco do catálogo (`project_ranking`…) ou `summary` para o conteúdo mandatório. */
    id: string;
    title: string;
    /** Nome da aba no XLSX (≤ 31 caracteres); sem ele a aba usa o título da seção. */
    sheetName?: string;
    description?: string;
    parts: ReportPart[];
}

export interface ReportContent {
    title: string;
    /** Linha abaixo do título (ex.: "Feira de Ciências 2026 · Relatório do evento"). */
    subtitle: string | null;
    /** ISO — quando o conteúdo foi montado. */
    generatedAt: string;
    sections: ReportSection[];
}

/** Atalhos usados pelos construtores — mantêm os avisos uniformes entre tipos. */
export const mutedNote = (text: string): ReportPart => ({ type: "note", tone: "muted", text });
export const infoNote = (text: string): ReportPart => ({ type: "note", tone: "info", text });

export const NOT_APPLICABLE_PREFIX = "Não se aplica: ";
export const NO_DATA_PREFIX = "Sem dados: ";

export const notApplicableSection = (id: string, title: string, reason: string): ReportSection => ({
    id,
    title,
    parts: [mutedNote(`${NOT_APPLICABLE_PREFIX}${reason}`)],
});

export const noDataSection = (id: string, title: string, reason: string): ReportSection => ({
    id,
    title,
    parts: [mutedNote(`${NO_DATA_PREFIX}${reason}`)],
});
