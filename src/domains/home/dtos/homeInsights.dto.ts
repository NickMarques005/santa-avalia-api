import { z } from "zod";

export const HOME_SUBMISSION_PERIODS = ["last24h", "last7days", "last30days", "semester", "year"] as const;
export type HomeSubmissionPeriod = (typeof HOME_SUBMISSION_PERIODS)[number];

export const SubmissionsQueryDto = z.object({
  period: z.enum(HOME_SUBMISSION_PERIODS).default("last30days"),
});

const MAX_COMPARABLE_EVENTS = 8;
export const EventAveragesQueryDto = z.object({
  eventIds: z
    .string()
    .default("")
    .transform((raw) => [...new Set(raw.split(",").map((id) => id.trim()).filter(Boolean))].slice(0, MAX_COMPARABLE_EVENTS)),
});

export interface HomeInsightEvent {
  id: string;
  name: string;
  status: string;
  imageUrl: string | null;
}

export interface HomeRecentlyEditedEvent {
  eventId: string;
  eventName: string;
  status: string;
  lastEditedAt: string;
  projectCount: number;
  imageUrl: string | null;
}

export interface HomeInsightsOverview {
  scoreDistribution: {
    bucket_0_4: number;
    bucket_5_6: number;
    bucket_7_8: number;
    bucket_9_10: number;
    globalAverage: number | null;
    evaluatedProjectCount: number;
    totalProjectCount: number;
  };
  completion: { completed: number; pending: number; absent: number };
  evaluatorRanking: {
    id: string;
    name: string;
    avatar?: string;
    completedEvaluations: number;
    totalAssigned: number;
    avgScore: number;
  }[];
}

export interface HomeEventAverage {
  eventId: string;
  eventName: string;
  projectNormalizedScoreSum: number;
  evaluatedProjectCount: number;
  totalProjectCount: number;
  updatedAt: string;
}

export interface HomeActiveEvaluation {
  id: string;
  evaluatorName: string;
  evaluatorAvatar?: string;
  eventId: string;
  eventName: string;
  projectId: string;
  projectName: string;
  projectImage?: string;
  lastActivityAt: string;
  progressPct: number;
  criteriaFilled: number;
  criteriaTotal: number;
  /** Só no modo "recent": nota final 0–10 da avaliação enviada. */
  score: number | null;
}

/** "active" = sendo preenchidas agora; "recent" = fallback com as últimas enviadas. */
export interface HomeActiveEvaluations {
  mode: "active" | "recent";
  items: HomeActiveEvaluation[];
}
