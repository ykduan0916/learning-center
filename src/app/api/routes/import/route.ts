import { z } from "zod";
import { routeUser } from "@/lib/routes/request";
import { checkOrigin, readJson, errorResponse } from "@/lib/http";
import { previewRoutesImport, mutateRoute } from "@/lib/routes/store";
import { routePackageSchema } from "@/lib/routes/schema";
import { ProfileError } from "@/lib/profiles";
const preview = z
  .object({ action: z.literal("preview"), package: routePackageSchema })
  .strict();
export async function POST(request: Request) {
  try {
    checkOrigin(request);
    const user = await routeUser(request),
      data = await readJson(request, 10 * 1024 * 1024);
    if (data?.action === "preview") {
      const p = preview.safeParse(data);
      if (!p.success)
        throw new ProfileError(
          400,
          "INVALID_PACKAGE",
          "文件格式或引用不完整，未导入。",
        );
      return Response.json(await previewRoutesImport(user.id, p.data.package), {
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (data?.operation?.type !== "import")
      throw new ProfileError(400, "INVALID_INPUT", "需要预览并确认路线文件。");
    return Response.json(await mutateRoute(user.id, data), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
