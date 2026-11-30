// Filtros aceitos na listagem de relatórios (?sort= e ?origin=).
export const REPORT_LIST_SORTS = ["date_desc", "date_asc", "name_asc", "name_desc", "size_desc", "size_asc"] as const;
export type ReportListSort = (typeof REPORT_LIST_SORTS)[number];

export const REPORT_LIST_ORIGINS = ["manual", "scheduled", "auto"] as const;
export type ReportListOrigin = (typeof REPORT_LIST_ORIGINS)[number];
