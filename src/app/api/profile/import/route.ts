import { currentUser, checkOrigin, readJson, errorResponse } from "@/lib/http";
import { writeProfile, ProfileError } from "@/lib/profiles";
import { exportSchema } from "@/lib/profile-schema";
import { z } from "zod";
const schema = z
  .object({
    revision: z.number().int().min(0),
    requestId: z.string().uuid(),
    data: exportSchema,
  })
  .strict();
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await currentUser(request);
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success)
      throw new ProfileError(
        400,
        "INVALID_IMPORT",
        "文件格式或版本不正确，未写入任何数据。",
      );
    const { revision, requestId, data } = parsed.data;
    return Response.json(
      await writeProfile(user.id, {
        revision,
        requestId,
        profile: { ...data.profile, goal: { ...data.profile.goal, id: null } },
      }),
    );
  } catch (e) {
    return errorResponse(e);
  }
}
