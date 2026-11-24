import type {
  ContextSource,
  RecommendationAnswer,
  RecommendationContext,
} from "./context";
export type Source = ContextSource & {
  domain: string;
  href?: string;
  versionLabel: string;
  dependencies: string[];
  feedbackByGoal?: Record<string, Feedback>;
  public: boolean;
};
export const feedbackLabels = {
  basic: "太基础",
  hard: "太难",
  learned: "已学过",
  irrelevant: "不相关",
  no_time: "暂时没时间",
} as const;
export type Feedback = keyof typeof feedbackLabels;
export type Batch = {
  id: string;
  revision: number;
  archived: boolean;
  createdAt: string;
  invalidated: boolean;
  references: RecommendationContext["references"];
  answer: RecommendationAnswer | null;
  feedback: { key: string; reason: Feedback }[];
  materials: {
    alias: string;
    key: string;
    title: string;
    href: string;
    version: string;
  }[];
};
export type Status = {
  id: string;
  state: "pending" | "succeeded" | "failed" | "cancelled" | "expired";
  code: string | null;
  batch: Batch | null;
};
export type Catalog = {
  userId: string;
  sources: Source[];
  defaultGoal: string;
  history: Batch[];
  pending: Status | null;
  hasMore: boolean;
};
export type Preview = { context: RecommendationContext };
