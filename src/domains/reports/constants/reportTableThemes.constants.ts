/**
 * Temas de tabela dos relatórios em planilha (XLSX). É a MESMA paleta da exportação de listas do front
 * (`shared/lib/export/themes/xlsxThemes.ts`) — cabeçalho, linha alternada e borda — para uma planilha de relatório e uma
 * exportação de usuários terem a cara do mesmo produto. Mudou lá, mude aqui. Hex sem `#`.
 */
export const REPORT_TABLE_THEME_IDS = ["none", "blue", "indigo", "green", "yellow", "orange", "red", "purple"] as const;
export type ReportTableThemeId = (typeof REPORT_TABLE_THEME_IDS)[number];

export interface ReportTableTheme {
    headerBg: string;
    headerText: string;
    rowAltBg: string;
    borderColor: string;
}

export const REPORT_TABLE_THEMES: Record<ReportTableThemeId, ReportTableTheme> = {
    none: { headerBg: "64748B", headerText: "FFFFFF", rowAltBg: "F8FAFC", borderColor: "E2E8F0" },
    blue: { headerBg: "3B82F6", headerText: "FFFFFF", rowAltBg: "EFF6FF", borderColor: "BFDBFE" },
    indigo: { headerBg: "6366F1", headerText: "FFFFFF", rowAltBg: "EEF2FF", borderColor: "C7D2FE" },
    green: { headerBg: "22C55E", headerText: "FFFFFF", rowAltBg: "F0FDF4", borderColor: "BBF7D0" },
    yellow: { headerBg: "EAB308", headerText: "FFFFFF", rowAltBg: "FEFCE8", borderColor: "FDE68A" },
    orange: { headerBg: "F97316", headerText: "FFFFFF", rowAltBg: "FFF7ED", borderColor: "FED7AA" },
    red: { headerBg: "EF4444", headerText: "FFFFFF", rowAltBg: "FEF2F2", borderColor: "FECACA" },
    purple: { headerBg: "A855F7", headerText: "FFFFFF", rowAltBg: "FAF5FF", borderColor: "E9D5FF" },
};
