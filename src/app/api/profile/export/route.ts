import { currentUser, errorResponse } from "@/lib/http";
import { readProfile, portableProfile } from "@/lib/profiles";
export async function GET(request: Request) {
  try {
    const user = await currentUser(request);
    const { profile } = await readProfile(user.id);
    return Response.json(
      {
        format: "learning-center/profile",
        version: 2,
        exportedAt: new Date().toISOString(),
        profile: portableProfile(profile),
      },
      {
        headers: {
          "Cache-Control": "no-store",
          "Content-Disposition": 'attachment; filename="learning-profile.json"',
        },
      },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
