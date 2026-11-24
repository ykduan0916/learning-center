import { NextResponse } from "next/server";
import { currentUser, checkOrigin, readJson, errorResponse } from "@/lib/http";
import {
  readLearningLayerView,
  mutateLearningLayer,
} from "@/lib/learning-layer/store";

export async function GET(request: Request) {
  try {
    const user = await currentUser(request);
    const url = new URL(request.url);
    const unitId = url.searchParams.get("unitId");
    const view = await readLearningLayerView(user.id, { unitId });
    return NextResponse.json(view);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await currentUser(request);
    const url = new URL(request.url);
    const unitId = url.searchParams.get("unitId");
    const body = await readJson(request);
    const view = await mutateLearningLayer(user.id, body, { unitId });
    return NextResponse.json(view);
  } catch (error) {
    return errorResponse(error);
  }
}
