import type {
  TutorContext,
  TutorRequest,
  Source,
  responseSchema,
} from "./context";
import type { z } from "zod";

export const intentLabels = {
  explain: "解释这里",
  hint: "给一个提示",
  review: "检查思路",
  demonstrate: "完整示范",
} as const;
export type TutorAnswer = z.infer<typeof responseSchema>;
export type TutorRecord = {
  id: string;
  createdAt: string;
  input: TutorRequest;
  usedHelpIds: string[];
  answer: TutorAnswer;
  model: string;
  promptVersion: string;
  packetHash: string;
  snapshotHash: string;
  revision: number;
};
export type TutorStatus = {
  id: string;
  state: "pending" | "succeeded" | "failed" | "cancelled" | "expired";
  code: string | null;
  createdAt: string;
  expiresAt: string;
  record?: TutorRecord;
};
export type TutorCatalog = {
  pendingRequest: TutorStatus | null;
  sources: Source[];
  defaultSourceIds: string[];
  revision: number;
  archived: boolean;
  snapshotHash: string;
  count: number;
};
export type TutorPreview = { context: TutorContext; revision: number };
export type TutorCommand = {
  requestId: string;
  revision: number;
  packetHash: string;
  input: TutorRequest;
};
