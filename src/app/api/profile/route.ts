import { currentUser, checkOrigin, readJson, errorResponse } from "@/lib/http";
import { readProfile, writeProfile } from "@/lib/profiles";
export async function GET(request: Request) {
  try {
    const user = await currentUser(request);
    return Response.json(await readProfile(user.id), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
export async function PUT(request: Request) {
  try {
    checkOrigin(request);
    const user = await currentUser(request);
    return Response.json(await writeProfile(user.id, await readJson(request)));
  } catch (e) {
    return errorResponse(e);
  }
}
