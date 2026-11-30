import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isAdminUser } from "@/lib/account/admin";
import { AdminLoginForm } from "@/components/admin/admin-login-form";
import "@/components/admin/admin.css";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "系统管理控制台 · 登录",
  robots: { index: false, follow: false },
};

export default async function AdminLoginPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (session && isAdminUser(session.user)) {
    redirect("/admin");
  }
  return (
    <main id="main" className="admin-login-stage">
      <AdminLoginForm />
    </main>
  );
}
