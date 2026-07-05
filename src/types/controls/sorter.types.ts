export const GLOBAL_SORTER_VALUES = [
  "dateDesc",
  "dateAsc",
  "nameAsc",
  "nameDesc",
  "createdAt",
  "updatedAt",
  "mostUsed",
  "mostAnswered",
  "leastAnswered",
  "gradeDesc",
  "gradeAsc",
] as const;

export type GlobalSorterValue = (typeof GLOBAL_SORTER_VALUES)[number];

export const isValidSorterValue = (v?: string): v is GlobalSorterValue =>
  !!v && GLOBAL_SORTER_VALUES.includes(v as GlobalSorterValue);
