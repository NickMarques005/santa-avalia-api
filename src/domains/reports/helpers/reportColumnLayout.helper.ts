import { ReportColumn, ReportContent, ReportRow } from "../documents/reportDocument.types";
import { formatReportCell } from "./reportFormat.helper";

/**
 * Largura das colunas das tabelas de PDF/Word (que não se autoajustam como a planilha). Cada coluna tem um mínimo — a
 * maior palavra, para nada quebrar no meio — e um ideal — o texto numa linha só, com teto. O que sobra da página é
 * dividido pelo "quanto cada coluna ainda quer crescer". Tabela larga demais (muitas colunas) vira página paisagem.
 */

/** Tabela com tantas colunas ou mais pede página paisagem (ex.: ranking com uma coluna de nota por formulário). */
export const LANDSCAPE_MIN_COLUMNS = 8;

const MAX_WORD_CHARS = 16;
const MAX_IDEAL_CHARS = 42;
const SAMPLE_ROWS = 200;

export const needsLandscape = (content: ReportContent): boolean =>
    content.sections.some((section) => section.parts.some((part) => part.type === "table" && part.columns.length >= LANDSCAPE_MIN_COLUMNS));

export interface ColumnSizing {
    min: number;
    ideal: number;
}

/** `measure` devolve a largura do texto (já com o preenchimento da célula) na unidade do renderizador. */
export const measureColumns = (columns: ReportColumn[], rows: ReportRow[], measure: (text: string, bold: boolean) => number): ColumnSizing[] => {
    const sample = rows.slice(0, SAMPLE_ROWS);
    const wordWidth = (text: string, bold: boolean): number => measure(text.slice(0, MAX_WORD_CHARS), bold);

    return columns.map((column) => {
        let min = Math.max(0, ...column.label.split(/\s+/).map((word) => wordWidth(word, true)));
        let ideal = 0;
        for (const row of sample) {
            const text = formatReportCell(row[column.key], column.kind);
            for (const line of text.split("\n")) {
                ideal = Math.max(ideal, measure(line.slice(0, MAX_IDEAL_CHARS), false));
                for (const word of line.split(/\s+/)) min = Math.max(min, wordWidth(word, false));
            }
        }
        return { min, ideal: Math.max(ideal, min) };
    });
};

/** Reparte `total` entre as colunas: mínimo de cada uma primeiro, depois o crescimento até o ideal, proporcional. */
export const allocateColumnWidths = (sizing: ColumnSizing[], total: number): number[] => {
    const sum = (values: number[]): number => values.reduce((acc, value) => acc + value, 0);
    const minSum = sum(sizing.map((column) => column.min));
    if (minSum >= total) return sizing.map((column) => (column.min * total) / minSum);

    const idealSum = sum(sizing.map((column) => column.ideal));
    if (idealSum <= total) return sizing.map((column) => (column.ideal * total) / idealSum);

    const growth = sum(sizing.map((column) => column.ideal - column.min));
    const extra = total - minSum;
    return sizing.map((column) => column.min + ((column.ideal - column.min) * extra) / growth);
};

/** Máximo de colunas por tabela no PDF/Word; acima disso a tabela é dividida em blocos de colunas. */
export const MAX_TABLE_COLUMNS = 9;

/** Colunas de identificação (ex.: Posição e Projeto) repetidas em todo bloco. */
const ANCHOR_COLUMNS = 2;

/**
 * Divide uma tabela larga em blocos de até `MAX_TABLE_COLUMNS` colunas. Cada bloco repete as colunas de identificação e
 * leva uma fatia das demais, em partes iguais (nenhum bloco sobra com uma ou duas colunas). As linhas são as mesmas
 * em todos os blocos, então subtotais e totais continuam na mesma posição.
 */
export const splitTableColumns = (columns: ReportColumn[], max: number = MAX_TABLE_COLUMNS): ReportColumn[][] => {
    if (columns.length <= max) return [columns];
    const anchors = columns.slice(0, ANCHOR_COLUMNS);
    const rest = columns.slice(ANCHOR_COLUMNS);
    const capacity = max - anchors.length;
    const blocks = Math.ceil(rest.length / capacity);
    const size = Math.ceil(rest.length / blocks);
    return Array.from({ length: blocks }, (_, index) => [...anchors, ...rest.slice(index * size, (index + 1) * size)]);
};
