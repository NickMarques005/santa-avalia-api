import { ReportContext, ReportType } from "@app-types/models/report.model.types";
import { ReportBlockDefinition } from "@app-types/features/report/report.types";

/**
 * Catálogo fixo dos relatórios (RDN Relatórios §2): que tipos cada contexto (evento × apresentação) oferece e que
 * peças cada tipo tem. Nunca editável por usuário/admin. A ordem das peças é a ordem de renderização (sem
 * reordenação). Peças com `chart: true` somem em CSV (reportBlockCatalog.service). O front lê este catálogo pela API —
 * `label` é também o título da seção no documento, e `description` é o texto de ajuda na tela de geração.
 */

type BlockText = Omit<ReportBlockDefinition, "id">;

/** Cada peça é escrita uma vez; o contexto só troca o texto quando a regra muda (ex.: anonimato só existe no evento). */
const BLOCKS = {
    answers_breakdown: { label: "Respostas por questão", description: "Resposta e nota de cada questão respondida.", chart: false },
    section_breakdown: { label: "Breakdown por seção", description: "Nota agrupada por seção (critério) do formulário.", chart: false },
    form_average_comparison: {
        label: "Comparação com a média do formulário",
        description: "Compara com as outras avaliações do mesmo formulário no projeto. Só aparece com mais de um avaliador.",
        chart: false,
    },
    evaluator_feedback: { label: "Feedback do avaliador", description: "Comentário geral deixado pelo avaliador.", chart: false },
    evaluation_time: {
        label: "Tempo de avaliação",
        description: "Quanto o cronômetro marcou em cada avaliação, comparado ao tempo sugerido.",
        chart: false,
    },
    per_evaluator_grades: { label: "Notas por avaliador", description: "Nota de cada avaliador em cada formulário.", chart: false },
    evaluations_detail: {
        label: "Respostas por avaliação",
        description: "Uma tabela por avaliação: seção, questão, resposta, nota da questão e nota final.",
        chart: false,
    },
    form_grades: {
        label: "Notas por formulário",
        description: "Nota de cada formulário, quanto ele pesa e quantos pontos soma na nota final.",
        chart: false,
    },
    std_deviation: { label: "Desvio padrão", description: "O quanto as notas dos avaliadores divergem.", chart: false },
    outliers: { label: "Outliers", description: "Avaliações destoantes identificadas na consolidação.", chart: false },
    score_chart: { label: "Gráfico de notas", description: "Aproveitamento por critério em gráfico de barras.", chart: true },
    project_ranking: { label: "Ranking de projetos", description: "Projetos ordenados pela nota final.", chart: false },
    evaluations_list: {
        label: "Avaliações realizadas",
        description: "Uma linha por avaliação concluída: projeto, avaliador, formulário, nota e situação.",
        chart: false,
    },
    score_distribution_chart: { label: "Distribuição de notas", description: "Quantos projetos caem em cada faixa de nota.", chart: true },
    evaluator_participation: { label: "Participação dos avaliadores", description: "Avaliações atribuídas × concluídas por avaliador.", chart: false },
    unevaluated_projects: { label: "Projetos sem avaliação", description: "Projetos sem nenhuma avaliação concluída.", chart: false },
    discipline_breakdown: { label: "Breakdown por disciplina", description: "Média, maior e menor nota por disciplina. Some com uma disciplina só.", chart: false },
    attention_flag: { label: "Seção de atenção", description: "Projetos abaixo da nota de referência de algum formulário.", chart: false },
    top_n_highlight: {
        label: "Destaque top N",
        description: "Destaque para os N projetos com melhor nota.",
        chart: false,
        param: { key: "top_n_highlight", type: "int", default: 5, min: 1, max: 20 },
    },
    criteria_comparison: {
        label: "Comparação por critério",
        description: "Aproveitamento médio de cada projeto em cada critério do formulário.",
        chart: false,
    },
    scatter_chart: { label: "Gráfico de dispersão", description: "Nota × número de avaliações de cada projeto.", chart: true },
    event_average_comparison: {
        label: "Comparação com a média do evento",
        description: "Compara a nota com a média do evento e da disciplina do projeto.",
        chart: false,
    },
    presentation_average_comparison: {
        label: "Comparação com a média da apresentação",
        description: "Compara a nota com a média da apresentação e da disciplina do projeto.",
        chart: false,
    },
} satisfies Record<string, BlockText>;

export type ReportBlockId = keyof typeof BLOCKS;

const block = (id: ReportBlockId, override?: Partial<BlockText>): ReportBlockDefinition => ({ id, ...BLOCKS[id], ...override });

/** Filtro que identifica a origem do tipo (o projeto, a avaliação ou o evento/apresentação inteiro). */
export type ReportRequiredFilter = "eventId" | "presentationId" | "projectId" | "evaluationId";

export interface ReportTypeDefinition {
    type: ReportType;
    /** "Avaliação", "Projeto"… — rótulo do tipo na interface. */
    label: string;
    /** Usado no título padrão: "Relatório de {titleLabel} — {origem}". */
    titleLabel: string;
    /** Linha abaixo do título no documento. */
    subtitle: string;
    requiredFilter: ReportRequiredFilter;
    /** Tipos com ranking de vários projetos: aceitam filtro por disciplina e agrupamento. */
    hasRanking: boolean;
    blocks: ReportBlockDefinition[];
}

const evaluationType = (anonymityNote: boolean): ReportTypeDefinition => ({
    type: "evaluation",
    label: "Avaliação",
    titleLabel: "avaliação",
    subtitle: "Relatório de avaliação",
    requiredFilter: "evaluationId",
    hasRanking: false,
    blocks: [
        block("answers_breakdown"),
        block("section_breakdown"),
        block("form_average_comparison"),
        block("evaluator_feedback", anonymityNote ? { description: "Comentário geral do avaliador (sem o nome, se o evento for anônimo)." } : undefined),
        block("evaluation_time", { description: "Quanto o cronômetro marcou nesta avaliação, comparado ao tempo sugerido." }),
    ],
});

export const REPORT_CATALOG: Record<ReportContext, ReportTypeDefinition[]> = {
    event: [
        evaluationType(true),
        {
            type: "project",
            label: "Projeto",
            titleLabel: "projeto",
            subtitle: "Relatório de projeto",
            requiredFilter: "projectId",
            hasRanking: false,
            blocks: [
                block("per_evaluator_grades", { description: "Nota de cada avaliador. Respeita o anonimato do evento." }),
                block("evaluations_detail"),
                block("section_breakdown", { description: "Nota média por critério de cada formulário." }),
                block("std_deviation"),
                block("outliers"),
                block("evaluator_feedback", { label: "Feedbacks consolidados", description: "Comentários de todos os avaliadores." }),
                block("evaluation_time"),
                block("event_average_comparison"),
                block("attention_flag", { label: "Sinalização de atenção", description: "Formulários com nota abaixo da referência configurada." }),
                block("score_chart"),
            ],
        },
        {
            type: "event",
            label: "Evento",
            titleLabel: "evento",
            subtitle: "Relatório do evento",
            requiredFilter: "eventId",
            hasRanking: true,
            blocks: [
                block("project_ranking"),
                block("evaluations_list"),
                block("score_distribution_chart"),
                block("evaluator_participation"),
                block("evaluation_time", { description: "Tempo médio e maior tempo por projeto, e quantas passaram do sugerido." }),
                block("unevaluated_projects"),
                block("discipline_breakdown"),
                block("attention_flag"),
            ],
        },
        {
            type: "comparative",
            label: "Comparativo",
            titleLabel: "comparativo",
            subtitle: "Relatório comparativo",
            requiredFilter: "eventId",
            hasRanking: true,
            blocks: [
                block("top_n_highlight"),
                block("criteria_comparison"),
                block("attention_flag", { label: "Sinalização de atenção", description: "Projetos abaixo da referência, com avaliações destoantes ou sem nota." }),
                block("scatter_chart"),
            ],
        },
    ],
    presentation: [
        evaluationType(false),
        {
            type: "project",
            label: "Projeto",
            titleLabel: "projeto",
            subtitle: "Relatório de projeto",
            requiredFilter: "projectId",
            hasRanking: false,
            blocks: [
                block("per_evaluator_grades"),
                block("evaluations_detail"),
                block("form_grades"),
                block("section_breakdown", { description: "Nota média por critério de cada formulário." }),
                block("std_deviation"),
                block("evaluator_feedback", { label: "Feedbacks consolidados", description: "Comentários de todos os avaliadores." }),
                block("evaluation_time"),
                block("presentation_average_comparison"),
                block("attention_flag", { label: "Situação", description: "Aprovado ou reprovado pela nota de corte. Só com nota de corte definida." }),
                block("score_chart"),
            ],
        },
        {
            type: "presentation",
            label: "Apresentação",
            titleLabel: "apresentação",
            subtitle: "Relatório da apresentação",
            requiredFilter: "presentationId",
            hasRanking: true,
            blocks: [
                block("project_ranking", { description: "Projetos ordenados pela nota final, com a situação pela nota de corte." }),
                block("form_grades", { description: "Nota de cada projeto em cada formulário." }),
                block("evaluations_list"),
                block("score_distribution_chart"),
                block("evaluator_participation", { description: "Avaliações atribuídas × concluídas, incluindo quem pegou um vínculo aberto." }),
                block("evaluation_time", { description: "Tempo médio e maior tempo por projeto, e quantas passaram do sugerido." }),
                block("unevaluated_projects"),
                block("discipline_breakdown"),
                block("attention_flag", { description: "Projetos abaixo da nota de corte. Só com nota de corte definida." }),
                block("top_n_highlight"),
                block("criteria_comparison"),
            ],
        },
    ],
};

/** `undefined` = o contexto não oferece esse tipo. */
export const getReportTypeDefinition = (context: ReportContext, type: ReportType): ReportTypeDefinition | undefined =>
    REPORT_CATALOG[context].find((definition) => definition.type === type);

export const getReportBlockCatalog = (context: ReportContext, type: ReportType): ReportBlockDefinition[] => getReportTypeDefinition(context, type)?.blocks ?? [];
