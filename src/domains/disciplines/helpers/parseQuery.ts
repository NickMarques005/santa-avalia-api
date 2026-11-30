import { Request } from "express";

export type DisciplineTypeFilterValue = "all" | "template" | "custom";
export type DisciplineLinkageFilterValue = "all" | "linked" | "unlinked";
export type DisciplineAcademicResponsibleFilterValue = "all" | "missing";

const TYPE_FILTER_VALUES: DisciplineTypeFilterValue[] = ["all", "template", "custom"];
const LINKAGE_FILTER_VALUES: DisciplineLinkageFilterValue[] = ["all", "linked", "unlinked"];
const ACADEMIC_RESPONSIBLE_FILTER_VALUES: DisciplineAcademicResponsibleFilterValue[] = ["all", "missing"];

export function parseDisciplineTypeFilter(req: Request): DisciplineTypeFilterValue | undefined {
  const raw = req.query.type as string | undefined;
  if (!raw) return undefined;
  const normalized = String(raw).trim();
  return (TYPE_FILTER_VALUES as string[]).includes(normalized)
    ? (normalized as DisciplineTypeFilterValue)
    : undefined;
}

export function parseDisciplineLinkageFilter(req: Request): DisciplineLinkageFilterValue | undefined {
  const raw = req.query.linkage as string | undefined;
  if (!raw) return undefined;
  const normalized = String(raw).trim();
  return (LINKAGE_FILTER_VALUES as string[]).includes(normalized)
    ? (normalized as DisciplineLinkageFilterValue)
    : undefined;
}

export function parseDisciplineAcademicResponsibleFilter(req: Request): DisciplineAcademicResponsibleFilterValue | undefined {
  const raw = req.query.academicResponsible as string | undefined;
  if (!raw) return undefined;
  const normalized = String(raw).trim();
  return (ACADEMIC_RESPONSIBLE_FILTER_VALUES as string[]).includes(normalized)
    ? (normalized as DisciplineAcademicResponsibleFilterValue)
    : undefined;
}
