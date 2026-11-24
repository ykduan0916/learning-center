import { learningUser } from "@/lib/learning/request";
import { readLearningSession } from "@/lib/learning/store";
import { errorResponse } from "@/lib/http";
import { ProfileError } from "@/lib/profiles";
import { z } from "zod";
import { exportTutorRecords } from "@/lib/tutor/store";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await learningUser(request),
      { id } = await params;
    if (!z.string().uuid().safeParse(id).success)
      throw new ProfileError(404, "NOT_FOUND", "没有找到这条学习记录。");
    const detail = await readLearningSession(user.id, id);
    const exporting = new URL(request.url).searchParams.get("export") === "1";
    return Response.json(
      exporting
        ? {
            format: "learning-center/learning-outcome",
            version: 1,
            exportedAt: new Date().toISOString(),
            record: detail,
            tutoring: await exportTutorRecords(user.id, id),
            note: "账号保存的内部试学记录；自评与数值核对不认证掌握。此文件不提供重新导入。",
          }
        : detail,
      {
        headers: {
          "Cache-Control": "private, no-store",
          ...(exporting
            ? {
                "Content-Disposition":
                  "attachment; filename=learning-outcome.json",
              }
            : {}),
        },
      },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
