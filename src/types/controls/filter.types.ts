export type GlobalPeriodFilterValue =
  | "thisWeek"
  | "thisMonth"
  | "next30Days"
  | "next3Months"
  | "lastMonth"
  | "last3Months"
  | "thisYear";

export const GLOBAL_PERIOD_FILTER_VALUES: GlobalPeriodFilterValue[] = [
  "thisWeek",
  "thisMonth",
  "next30Days",
  "next3Months",
  "lastMonth",
  "last3Months",
  "thisYear",
];

export const isValidPeriodFilterValue = (v: unknown): v is GlobalPeriodFilterValue =>
  typeof v === "string" && (GLOBAL_PERIOD_FILTER_VALUES as string[]).includes(v);
