import type { LearnerProfile } from "@/lib/profile-schema";
import type { ProfileView } from "./profile-editor";
import {
  experienceLabel,
  learningModeLabel,
} from "./onboarding/profile-options";
import { ProfileOpenLearnerBoard } from "./profile-open-learner-board";

export function ProfileOverview({
  profile,
  onEdit,
}: {
  profile: LearnerProfile;
  onEdit: (view: ProfileView) => void;
}) {
  return (
    <>
      <p className="profile-search-entry">
        <a href="/star-map">探索我的知识星图</a>
        <a href="/search">找回看过的资料与学习成果</a>
        <a href="/recommend">下一步学什么</a>
      </p>
      <div className="profile-overview">
        <section className="profile-summary">
          <div className="section-heading">
            <h2>目前的你</h2>
            <button
              className="text-button"
              onClick={() => onEdit("onboarding")}
            >
              调整背景与方式 <span aria-hidden="true">↗</span>
            </button>
          </div>
          <dl className="summary-list">
            <div>
              <dt>目前从事</dt>
              <dd>{profile.background || "未填写"}</dd>
            </div>
            <div>
              <dt>工作年限</dt>
              <dd>{experienceLabel(profile)}</dd>
            </div>
            <div>
              <dt>开始方式</dt>
              <dd>{learningModeLabel(profile)}</dd>
            </div>
          </dl>
        </section>
        <section className="goal-panel">
          <h2>{profile.goal.topic || "你想弄懂的事，\n可以慢慢清晰。"}</h2>
          {profile.goal.outcome && <p>{profile.goal.outcome}</p>}
          <button className="next" onClick={() => onEdit("goal")}>
            {profile.goal.topic ? "调整学习目标" : "补充学习目标"}
            <span aria-hidden="true">→</span>
          </button>
        </section>
      </div>
      <nav className="profile-shortcuts" aria-label="按需补充画像">
        <button onClick={() => onEdit("motives")}>
          <span className="shortcut-icon" aria-hidden="true">
            ◇
          </span>
          <span>
            <strong>为什么想学</strong>
          </span>
          <span aria-hidden="true">↗</span>
        </button>
        <button onClick={() => onEdit("conditions")}>
          <span className="shortcut-icon" aria-hidden="true">
            ◷
          </span>
          <span>
            <strong>时间与材料</strong>
            {profile.weeklyMinutes !== null && (
              <small>每周约 {profile.weeklyMinutes} 分钟</small>
            )}
          </span>
          <span aria-hidden="true">↗</span>
        </button>
        <button onClick={() => onEdit("data")}>
          <span className="shortcut-icon" aria-hidden="true">
            ↥
          </span>
          <span>
            <strong>画像文件</strong>
          </span>
          <span aria-hidden="true">↗</span>
        </button>
      </nav>
      <ProfileOpenLearnerBoard profile={profile} />
    </>
  );
}
