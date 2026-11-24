"use client";
import { useEffect, useRef, useState } from "react";
import type { ProfileRecord } from "@/lib/profile-schema";
import { ProfileFields } from "./profile-fields";
import { useProfileEditor } from "./use-profile-editor";
import { OnboardingFlow } from "./onboarding/onboarding-flow";
import { ProfileFeedback, ProfileDataTools } from "./profile-feedback";
import { ProfileOverview } from "./profile-overview";

export type ProfileView =
  "overview" | "onboarding" | "goal" | "conditions" | "motives" | "data";
export type ProfileEditorState = ReturnType<typeof useProfileEditor>;
export function ProfileEditor({
  initial,
  user,
}: {
  initial: ProfileRecord;
  user: { id: string; name: string };
}) {
  const editor = useProfileEditor(initial, user.id);
  const [view, setView] = useState<ProfileView>(
    initial.profile.onboardingCompleted ? "overview" : "onboarding",
  );
  const [finishing, setFinishing] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const firstView = useRef(view);
  const { profile, record, dirty, blocked, saving, status, update, save } =
    editor;
  useEffect(() => {
    if (
      finishing &&
      !dirty &&
      !saving &&
      !blocked &&
      record.profile.onboardingCompleted
    ) {
      setFinishing(false);
      if (!initial.profile.onboardingCompleted) window.location.assign("/");
      else setView("overview");
    }
  }, [
    finishing,
    dirty,
    saving,
    blocked,
    record,
    initial.profile.onboardingCompleted,
  ]);
  useEffect(() => {
    if (firstView.current !== view) heading.current?.focus();
    firstView.current = view;
  }, [view]);
  const saveStatus = (
    <span className="save-status" role="status" aria-live="polite">
      <i
        aria-hidden="true"
        className={dirty || blocked || !record.revision ? "pending" : "saved"}
      />
      {status}
    </span>
  );
  const feedback = <ProfileFeedback editor={editor} userId={user.id} />;
  if (view === "onboarding")
    return (
      <OnboardingFlow
        profile={profile}
        update={update}
        finishing={finishing}
        blocked={blocked}
        status={saveStatus}
        feedback={feedback}
        onExit={() => void editor.logout()}
        onFinish={() => {
          update({ onboardingStep: 3, onboardingCompleted: true });
          setFinishing(true);
          if (blocked) void save();
        }}
      />
    );
  const titles = {
    overview: "这是你的学习起点",
    goal: "最近想学懂什么？",
    conditions: "给学习留一点空间",
    motives: "这次学习，是为了什么？",
    data: "你掌握自己的画像",
  };
  return (
    <main className="profile-main" id="main">
      <div className="profile-heading">
        <div>
          <p className="step-caption">{user.name}的学习中心</p>
          <h1 ref={heading} tabIndex={-1}>
            {titles[view]}
          </h1>
        </div>
        <div className="profile-account">
          <a href="/" className="text-button">
            回到学习首页
          </a>
          {saveStatus}
          <button className="text-button" onClick={() => void editor.logout()}>
            退出账号
          </button>
        </div>
      </div>
      {feedback}
      {view === "overview" ? (
        <ProfileOverview profile={profile} onEdit={setView} />
      ) : (
        <section className="profile-edit">
          <div className="profile-edit-header">
            <button className="text-button" onClick={() => setView("overview")}>
              ← 返回我的起点
            </button>
            <button
              className="small-button"
              disabled={saving || (!dirty && !blocked && record.revision > 0)}
              onClick={() => void save()}
            >
              立即保存
            </button>
          </div>
          {view === "data" ? (
            <ProfileDataTools editor={editor} />
          ) : (
            <ProfileFields profile={profile} update={update} section={view} />
          )}
        </section>
      )}
    </main>
  );
}
