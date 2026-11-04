import { ReportType } from "@app-types/models/report.model.types";
import { ReportBlockDefinition } from "@app-types/features/report/report.types";

/**
 * Catálogo fixo de peças por tipo de relatório (RDN Relatórios §2). NUNCA
 * editável por usuário/admin — mesmo padrão arquitetural de
 * EVENT_ROLE_PERMISSIONS (`const` estático). Ordem de renderização é sempre
 * a ordem declarada aqui, sem reordenação pelo usuário. Blocos com `chart:
 * true` são removidos automaticamente em CSV (§3, aplicado em
 * reportBlockCatalog.service.ts).
 */
export const REPORT_BLOCK_CATALOG: Record<ReportType, ReportBlockDefinition[]> = {
    evaluation: [
        { id: "answers_breakdown", label: "Respostas por questão", description: "Respostas por questão com score individual", chart: false },
        { id: "section_breakdown", label: "Breakdown por seção", description: "Breakdown de score por seção", chart: false },
        {
            id: "form_average_comparison",
            label: "Comparação com a média do formulário",
            description: "Só aparece se houver múltiplos avaliadores no formAssignment",
            chart: false,
        },
        { id: "evaluator_feedback", label: "Feedback do avaliador", description: "Feedback geral deixado pelo avaliador", chart: false },
    ],
    project: [
        {
            id: "per_evaluator_grades",
            label: "Notas por avaliador",
            description: "Respeita event.settings.evaluation.anonymous",
            chart: false,
        },
        {
            id: "evaluations_detail",
            label: "Respostas por avaliação",
            description: "Uma tabela por avaliação: seção, questão, obrigatória, resposta, nota da questão e nota final",
            chart: false,
        },
        { id: "section_breakdown", label: "Breakdown por seção", description: "Score médio por critério de cada formulário", chart: false },
        { id: "std_deviation", label: "Desvio padrão", description: "Desvio padrão entre avaliadores", chart: false },
        { id: "outliers", label: "Outliers", description: "Indicador de outliers (ConsolidatedResult.outliers)", chart: false },
        { id: "evaluator_feedback", label: "Feedbacks consolidados", description: "Feedbacks consolidados dos avaliadores", chart: false },
        {
            id: "event_average_comparison",
            label: "Comparação com a média do evento",
            description: "Comparação com a média do evento para a disciplina do projeto",
            chart: false,
        },
        {
            id: "attention_flag",
            label: "Sinalização de atenção",
            description: "Sinaliza se totalGrade está abaixo da nota de referência do formulário",
            chart: false,
        },
        { id: "score_chart", label: "Gráfico de notas", description: "Gráfico de nota por critério/seção", chart: true },
    ],
    event: [
        { id: "project_ranking", label: "Ranking de projetos", description: "Ranking de projetos por nota final", chart: false },
        {
            id: "evaluations_list",
            label: "Avaliações realizadas",
            description: "Uma linha por avaliação concluída: projeto, avaliador, formulário, nota e situação",
            chart: false,
        },
        {
            id: "score_distribution_chart",
            label: "Distribuição de notas",
            description: "Histograma normalizado 0-10 (mesma agregação de ScoreDistributionDocument)",
            chart: true,
        },
        {
            id: "evaluator_participation",
            label: "Participação dos avaliadores",
            description: "assignedCount vs. completedCount por avaliador",
            chart: false,
        },
        { id: "unevaluated_projects", label: "Projetos sem avaliação", description: "Projetos sem nenhuma avaliação completed", chart: false },
        {
            id: "discipline_breakdown",
            label: "Breakdown por disciplina",
            description: "Omitido automaticamente se o evento só tem 1 disciplina",
            chart: false,
        },
        {
            id: "attention_flag",
            label: "Seção de atenção",
            description: "Projetos abaixo da média configurada de algum formulário",
            chart: false,
        },
    ],
    comparative: [
        {
            id: "top_n_highlight",
            label: "Destaque top N",
            description: "Destaque para os N melhores projetos",
            chart: false,
            param: { key: "top_n_highlight", type: "int", default: 5, min: 1, max: 20 },
        },
        {
            id: "criteria_comparison",
            label: "Comparação por critério",
            description: "Aproveitamento médio de cada projeto em cada critério (seção) do formulário",
            chart: false,
        },
        { id: "attention_flag", label: "Sinalização de atenção", description: "Destaque para os que precisam de atenção", chart: false },
        { id: "scatter_chart", label: "Gráfico de dispersão", description: "Nota x número de avaliações", chart: true },
    ],
};

export const getReportBlockCatalog = (type: ReportType): ReportBlockDefinition[] => REPORT_BLOCK_CATALOG[type];
