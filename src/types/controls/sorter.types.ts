export const GLOBAL_SORTER_VALUES = [
  "dateDesc",
  "dateAsc",
  "nameAsc",
  "nameDesc",
  "createdAt",
  "eventDate",
  "updatedAt",
  "mostUsed",
  "mostAnswered",
  "leastAnswered",
  "mostProjects",
  "gradeDesc",
  "gradeAsc",
  "mostSaved",
] as const;

export type GlobalSorterValue = (typeof GLOBAL_SORTER_VALUES)[number];

export const isValidSorterValue = (v?: string): v is GlobalSorterValue =>
  !!v && GLOBAL_SORTER_VALUES.includes(v as GlobalSorterValue);
