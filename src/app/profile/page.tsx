import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { readProfile } from "@/lib/profiles";
import { ProfileEditor } from "@/components/profile-editor";
export const dynamic = "force-dynamic";
export default async function ProfilePage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const record = await readProfile(session.user.id);
  return (
    <ProfileEditor
      initial={record}
      user={{ id: session.user.id, name: session.user.name }}
    />
  );
}
