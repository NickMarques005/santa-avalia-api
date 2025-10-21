export const GLOBAL_SORTER_VALUES = [
  "recent",
  "oldest",
  "name_asc",
  "name_desc",
  "created_at",
  "updated_at",
  "most_used",
  "most_answered",
  "least_answered",
] as const;

export type GlobalSorterValue = (typeof GLOBAL_SORTER_VALUES)[number];

export const isValidSorterValue = (v?: string): v is GlobalSorterValue =>
  !!v && GLOBAL_SORTER_VALUES.includes(v as GlobalSorterValue);