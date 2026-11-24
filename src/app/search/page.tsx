import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { readSearchState } from "@/lib/search/store";
import { SearchWorkspace } from "@/components/search/workspace";
import "@/components/search/search.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "找回资料 · 学习中心" };
export default async function SearchPage() {
  const s = await auth.api.getSession({ headers: await headers() });
  if (!s) redirect("/login");
  return <SearchWorkspace initial={await readSearchState(s.user.id)} />;
}
