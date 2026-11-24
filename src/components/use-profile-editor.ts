"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { authClient } from "./auth-form";
import {
  exportSchema,
  type LearnerProfile,
  type ProfileRecord,
} from "@/lib/profile-schema";
type Pending = { revision: number; requestId: string; profile: LearnerProfile };
function download(data: unknown, name: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function useProfileEditor(initial: ProfileRecord, userId: string) {
  const [profile, setProfile] = useState(initial.profile);
  const [record, setRecord] = useState(initial);
  const [status, setStatus] = useState(
    initial.revision ? "已保存" : "尚未保存",
  );
  const [error, setError] = useState("");
  const [expired, setExpired] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<LearnerProfile | null>(null);
  const [imported, setImported] = useState<LearnerProfile | null>(null);
  const current = useRef(profile);
  const version = useRef(initial.revision);
  const pending = useRef<Pending | null>(null);
  const active = useRef(false);
  const saved = useRef(JSON.stringify(initial.profile));
  const draftKey = `learning-profile:${userId}`;
  const dirty = JSON.stringify(profile) !== JSON.stringify(record.profile);
  current.current = profile;
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(draftKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        const result = exportSchema.safeParse(parsed);
        if (
          result.success &&
          JSON.stringify(result.data.profile) !== saved.current
        )
          setDraft(result.data.profile);
      }
    } catch {
      /* Cache is optional; server persistence is authoritative. */
    }
  }, [draftKey]);
  useEffect(() => {
    if (!dirty) return;
    try {
      sessionStorage.setItem(
        draftKey,
        JSON.stringify({
          format: "learning-center/profile",
          version: 2,
          exportedAt: new Date().toISOString(),
          profile,
        }),
      );
    } catch {
      /* Keep the live form even when browser storage is unavailable. */
    }
  }, [profile, dirty, draftKey]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (JSON.stringify(current.current) !== saved.current || active.current) {
        e.preventDefault();
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  const save = useCallback(async () => {
    if (active.current) return;
    active.current = true;
    setSaving(true);
    setStatus("保存中…");
    setError("");
    if (!pending.current)
      pending.current = {
        profile: structuredClone(current.current),
        revision: version.current,
        requestId: crypto.randomUUID(),
      };
    const sent = pending.current;
    try {
      const response = await fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sent),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 400) pending.current = null;
        setBlocked(true);
        setStatus("保存未完成");
        setError(result.message);
        if (response.status === 401) setExpired(true);
        return;
      }
      const next = result as ProfileRecord;
      version.current = next.revision;
      saved.current = JSON.stringify(next.profile);
      setRecord(next);
      pending.current = null;
      setBlocked(false);
      const changed =
        JSON.stringify(current.current) !== JSON.stringify(sent.profile);
      if (changed) {
        const remaining = {
          ...current.current,
          goal: { ...current.current.goal, id: next.profile.goal.id },
        };
        current.current = remaining;
        setProfile(remaining);
        setStatus("编辑中");
      } else {
        current.current = next.profile;
        setProfile(next.profile);
        setStatus("已保存");
        try {
          sessionStorage.removeItem(draftKey);
        } catch {}
      }
    } catch {
      setBlocked(true);
      setStatus("保存未完成");
      setError("连接中断，当前草稿仍在。重试会核对同一次保存，不重复写入。");
    } finally {
      active.current = false;
      setSaving(false);
    }
  }, [draftKey]);
  useEffect(() => {
    if (!dirty || blocked || saving) return;
    setStatus("编辑中");
    const timer = setTimeout(() => void save(), 900);
    return () => clearTimeout(timer);
  }, [profile, dirty, blocked, saving, save]);
  function update(patch: Partial<LearnerProfile>) {
    setProfile((p) => ({ ...p, ...patch }));
  }
  async function reloadSaved() {
    if (!confirm("重新读取将替换当前表单。若需要保留，请先下载当前草稿。"))
      return;
    try {
      const r = await fetch("/api/profile");
      const next = await r.json();
      if (!r.ok) {
        setError(next.message);
        return;
      }
      current.current = next.profile;
      version.current = next.revision;
      saved.current = JSON.stringify(next.profile);
      pending.current = null;
      setRecord(next);
      setProfile(next.profile);
      setBlocked(false);
      setError("");
      setDraft(null);
      setStatus("已保存");
      try {
        sessionStorage.removeItem(draftKey);
      } catch {}
    } catch {
      setError("读取失败，当前表单未改变。");
    }
  }
  function exportDraft() {
    download(
      {
        format: "learning-center/profile",
        version: 2,
        exportedAt: new Date().toISOString(),
        profile: { ...profile, goal: { ...profile.goal, id: null } },
      },
      "learning-profile-draft.json",
    );
  }
  async function pickImport(file: File | undefined) {
    if (!file) return;
    try {
      if (file.size > 32768) throw Error();
      const parsed = exportSchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success) throw Error();
      setImported(parsed.data.profile);
    } catch {
      setError("导入文件格式或版本不正确，未修改当前画像。");
    }
  }
  async function logout() {
    if (
      (dirty || saving) &&
      !confirm("还有未保存的内容。退出前可以取消并下载草稿，仍要退出吗？")
    )
      return;
    try {
      const result = await authClient.signOut();
      if (result.error) {
        setError("退出未成功，请重试。");
        return;
      }
      location.assign("/login");
    } catch {
      setError("暂时无法退出，请重试。");
    }
  }
  return {
    profile,
    setProfile,
    record,
    status: dirty && status === "已保存" ? "编辑中" : status,
    error,
    setError,
    expired,
    setExpired,
    blocked,
    setBlocked,
    saving,
    draft,
    setDraft,
    imported,
    setImported,
    dirty,
    draftKey,
    save,
    update,
    reloadSaved,
    exportDraft,
    pickImport,
    logout,
    download,
  };
}
