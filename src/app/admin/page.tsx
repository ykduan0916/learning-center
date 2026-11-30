import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import {
  getAdminOverview,
  getAdminSystemStatus,
  isAdminUser,
  listManagedUsersPage,
} from "@/lib/account/admin";
import { listSourcesGovernance } from "@/lib/content-pipeline/incremental";
import { AdminConsole } from "@/components/admin/admin-console";
import "@/components/admin/admin.css";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "系统管理控制台 · 学习中心",
  robots: { index: false, follow: false },
};

export default async function AdminConsolePage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    redirect("/admin/login");
  }
  if (!isAdminUser(session.user)) {
    redirect("/");
  }

  const [overview, usersPage, systemStatus, sourcesGov] = await Promise.all([
    getAdminOverview(),
    listManagedUsersPage({ page: 1, pageSize: 20, role: "all", sort: "created_desc" }),
    getAdminSystemStatus({ testMail: false }),
    listSourcesGovernance(undefined, { domainId: "ai-agents" }),
  ]);

  return (
    <AdminConsole
      adminUser={{
        id: session.user.id,
        name: session.user.name || "系统管理员",
        image: session.user.image ?? null,
      }}
      initialOverview={overview}
      initialUsersPage={usersPage}
      initialSystemStatus={systemStatus}
      initialSourcesGov={sourcesGov}
    />
  );
}
