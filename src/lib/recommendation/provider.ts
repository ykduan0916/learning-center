import { tutorCredential } from "../tutor/provider";
import { callModel } from "./transport";
import type { RecommendationContext } from "./context";
export type RecommendationProvider = (
  context: RecommendationContext,
) => ReturnType<typeof callModel>;
export const createRecommendationProvider =
  (
    credential: () => Promise<string>,
    request: typeof fetch = fetch,
  ): RecommendationProvider =>
  async (context) =>
    callModel(context, await credential(), request);
// Same approved endpoint/model and test credential protection; different scoped prompt.
export const cloudRecommendation =
  createRecommendationProvider(tutorCredential);
