/**
 * "Tempo de avaliação": o que o cronômetro (`evaluation.timer`) marcou nas avaliações enviadas, contra o tempo
 * sugerido da origem (evento: "Tempo por avaliação"; apresentação: "Tempo por projeto"). O limite só sinaliza — o
 * cronômetro segue contando o excedente. Mesmo bloco nos três níveis: uma avaliação, um projeto e a visão geral.
 */
import { ReportBlockDefinition } from "@app-types/features/report/report.types";
import { ReportRow, ReportSection, infoNote, noDataSection, notApplicableSection } from "../../documents/reportDocument.types";
import { kv } from "./reportBlocks.shared";

/** Uma avaliação enviada com cronômetro. */
export interface TimedEvaluation {
    projectId: string;
    projectName: string;
    /** Já anonimizado quando a origem esconde quem avaliou. */
    evaluatorLabel: string;
    formTitle: string;
    elapsedMs: number;
}

export interface EvaluationTimeData {
    records: TimedEvaluation[];
    /** Tempo sugerido em minutos; `null` = a origem não define (ou o cronômetro está desligado). */
    limitMinutes: number | null;
}

/** Sem dado carregado (relatório antigo ou bloco não pedido). */
export const NO_EVALUATION_TIME: EvaluationTimeData = { records: [], limitMinutes: null };

/** "1h 05min" · "12min 05s" · "45s". */
export const formatDuration = (ms: number): string => {
    const total = Math.round(ms / 1000);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}min`;
    if (minutes > 0) return `${minutes}min ${String(seconds).padStart(2, "0")}s`;
    return `${seconds}s`;
};

const limitMs = (data: EvaluationTimeData) => (data.limitMinutes ? data.limitMinutes * 60_000 : null);

/** "+3min 10s" quando passou do sugerido; `null` dentro do tempo ou sem limite. */
const overtime = (elapsedMs: number, data: EvaluationTimeData): string | null => {
    const limit = limitMs(data);
    return limit !== null && elapsedMs > limit ? `+${formatDuration(elapsedMs - limit)}` : null;
};

const average = (values: number[]) => values.reduce((total, value) => total + value, 0) / values.length;

const limitNote = (data: EvaluationTimeData) =>
    data.limitMinutes
        ? infoNote(`Tempo sugerido: ${data.limitMinutes} min por avaliação. Passar do tempo só é sinalizado — a avaliação continua valendo.`)
        : infoNote("Sem tempo sugerido definido: o cronômetro só registrou quanto cada avaliação levou.");

/** Sem registro: se não há limite, o cronômetro provavelmente nem estava ligado — o motivo certo muda a mensagem. */
const emptySection = (definition: ReportBlockDefinition, data: EvaluationTimeData, subject: string): ReportSection =>
    data.limitMinutes === null
        ? notApplicableSection(definition.id, definition.label, "o cronômetro de avaliação não foi usado.")
        : noDataSection(definition.id, definition.label, `${subject} não tem avaliação cronometrada.`);

/** Uma avaliação (relatório de avaliação). */
export const singleEvaluationTimeBlock = (definition: ReportBlockDefinition, data: EvaluationTimeData): ReportSection => {
    const record = data.records[0];
    if (!record) return emptySection(definition, data, "esta avaliação");
    const over = overtime(record.elapsedMs, data);
    return {
        id: definition.id,
        title: definition.label,
        parts: [
            {
                type: "keyValue",
                entries: [
                    kv("Tempo registrado", formatDuration(record.elapsedMs)),
                    kv("Tempo sugerido", data.limitMinutes ? `${data.limitMinutes} min` : "Não definido"),
                    ...(data.limitMinutes ? [kv("Situação", over ? `Passou do tempo (${over})` : "Dentro do tempo")] : []),
                ],
            },
        ],
    };
};

/** Avaliações de um projeto, uma linha por avaliação + a média. */
export const projectEvaluationTimeBlock = (definition: ReportBlockDefinition, data: EvaluationTimeData): ReportSection => {
    if (data.records.length === 0) return emptySection(definition, data, "o projeto");
    const rows: ReportRow[] = [...data.records]
        .sort((a, b) => a.formTitle.localeCompare(b.formTitle, "pt-BR") || a.evaluatorLabel.localeCompare(b.evaluatorLabel, "pt-BR", { numeric: true }))
        .map((record) => ({
            evaluator: record.evaluatorLabel,
            form: record.formTitle,
            time: formatDuration(record.elapsedMs),
            over: overtime(record.elapsedMs, data),
        }));
    return {
        id: definition.id,
        title: definition.label,
        parts: [
            {
                type: "table",
                columns: [
                    { key: "evaluator", label: "Avaliador", weight: 2.5 },
                    { key: "form", label: "Formulário", weight: 2.5 },
                    { key: "time", label: "Tempo", align: "right", weight: 1.2 },
                    ...(data.limitMinutes ? [{ key: "over", label: "Além do sugerido", align: "right" as const, weight: 1.2 }] : []),
                ],
                rows: [...rows, { evaluator: `Média (${rows.length})`, time: formatDuration(average(data.records.map((record) => record.elapsedMs))) }],
                totalRows: [rows.length],
            },
            limitNote(data),
        ],
    };
};

/** Visão geral: uma linha por projeto (sem nomes de avaliador) + o total. */
export const overviewEvaluationTimeBlock = (definition: ReportBlockDefinition, data: EvaluationTimeData, scopeProjectIds?: Set<string>): ReportSection => {
    const records = scopeProjectIds ? data.records.filter((record) => scopeProjectIds.has(record.projectId)) : data.records;
    if (records.length === 0) return emptySection(definition, data, "o escopo deste relatório");
    const limit = limitMs(data);
    const byProject = new Map<string, TimedEvaluation[]>();
    for (const record of records) byProject.set(record.projectId, [...(byProject.get(record.projectId) ?? []), record]);

    const rows: ReportRow[] = Array.from(byProject.values())
        .map((items) => {
            const times = items.map((item) => item.elapsedMs);
            return {
                project: items[0].projectName,
                timed: items.length,
                average: formatDuration(average(times)),
                longest: formatDuration(Math.max(...times)),
                over: limit === null ? null : items.filter((item) => item.elapsedMs > limit).length,
            };
        })
        .sort((a, b) => String(a.project).localeCompare(String(b.project), "pt-BR", { sensitivity: "base" }));

    const all = records.map((record) => record.elapsedMs);
    return {
        id: definition.id,
        title: definition.label,
        parts: [
            {
                type: "keyValue",
                entries: [
                    kv("Avaliações cronometradas", records.length, "integer"),
                    kv("Tempo médio por avaliação", formatDuration(average(all))),
                    kv("Maior tempo", formatDuration(Math.max(...all))),
                    ...(limit !== null ? [kv("Passaram do tempo sugerido", all.filter((value) => value > limit).length, "integer" as const)] : []),
                ],
            },
            {
                type: "table",
                columns: [
                    { key: "project", label: "Projeto", weight: 3 },
                    { key: "timed", label: "Cronometradas", kind: "integer", align: "right" },
                    { key: "average", label: "Tempo médio", align: "right", weight: 1.2 },
                    { key: "longest", label: "Maior tempo", align: "right", weight: 1.2 },
                    ...(limit !== null ? [{ key: "over", label: "Além do sugerido", kind: "integer" as const, align: "right" as const }] : []),
                ],
                rows,
            },
            limitNote(data),
        ],
    };
};
