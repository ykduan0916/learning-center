"use client";
import { AuthForm, authClient } from "./auth-form";
import type { ProfileEditorState } from "./profile-editor";

export function ProfileFeedback({
  editor: e,
  userId,
}: {
  editor: ProfileEditorState;
  userId: string;
}) {
  return (
    <>
      {e.error && (
        <div className="notice error" role="alert">
          <p>{e.error}</p>
          <div className="actions">
            {!e.expired && (
              <button onClick={() => void e.save()} disabled={e.saving}>
                重试保存
              </button>
            )}
            <button onClick={e.exportDraft}>下载当前草稿</button>
            <button onClick={() => void e.reloadSaved()} disabled={e.saving}>
              重新读取已保存版本
            </button>
          </div>
        </div>
      )}
      {e.expired && (
        <div className="notice">
          <p>请重新登录。当前画像表单会保留。</p>
          <AuthForm
            onSuccess={() => {
              void authClient
                .getSession()
                .then((result) => {
                  if (result.data?.user.id !== userId) {
                    e.setError(
                      "重新登录的账号不同，未提交原账号的草稿。请下载草稿后退出，再登录原账号。",
                    );
                    return;
                  }
                  e.setExpired(false);
                  void e.save();
                })
                .catch(() =>
                  e.setError("暂时无法核对登录状态，草稿仍保留，请重试登录。"),
                );
            }}
          />
        </div>
      )}
      {e.draft && (
        <div className="notice">
          <p>发现上次未提交的草稿。恢复后请先核对，再保存。</p>
          <div className="actions">
            <button
              onClick={() => {
                e.setProfile({
                  ...e.draft!,
                  goal: { ...e.draft!.goal, id: e.record.profile.goal.id },
                });
                e.setDraft(null);
                e.setBlocked(true);
                e.setError("草稿已放回表单，请核对后点击重试保存。");
              }}
            >
              恢复到表单
            </button>
            <button
              onClick={() =>
                e.download(
                  {
                    format: "learning-center/profile",
                    version: 2,
                    exportedAt: new Date().toISOString(),
                    profile: {
                      ...e.draft!,
                      goal: { ...e.draft!.goal, id: null },
                    },
                  },
                  "previous-draft.json",
                )
              }
            >
              下载旧草稿
            </button>
            <button
              onClick={() => {
                e.setDraft(null);
                try {
                  sessionStorage.removeItem(e.draftKey);
                } catch {}
              }}
            >
              忽略草稿
            </button>
          </div>
        </div>
      )}
    </>
  );
}
export function ProfileDataTools({
  editor: e,
}: {
  editor: ProfileEditorState;
}) {
  return (
    <div className="data-tools">
      <div className="data-action">
        <div>
          <h2>已保存的画像</h2>
        </div>
        <a className="small-button" href="/api/profile/export" download>
          导出已保存画像
        </a>
      </div>
      <div className="data-action">
        <div>
          <h2>手头的草稿</h2>
        </div>
        <button className="small-button" onClick={e.exportDraft}>
          下载当前草稿
        </button>
      </div>
      <label className="import-label">
        导入画像
        <input
          type="file"
          accept="application/json,.json"
          disabled={e.saving}
          onChange={(event) => {
            void e.pickImport(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        <small>支持本产品导出的 v1 / v2 JSON 文件。</small>
      </label>
      {e.imported && (
        <div className="notice">
          <p>
            将用文件替换当前画像：
            {e.imported.goal.topic || e.imported.background || "尚未填写目标"}
            。你的账号和目标标识保留。
          </p>
          <div className="actions">
            <button
              disabled={e.saving || e.blocked}
              onClick={() => {
                e.setProfile({
                  ...e.imported!,
                  goal: { ...e.imported!.goal, id: e.record.profile.goal.id },
                });
                e.setImported(null);
              }}
            >
              确认替换并保存
            </button>
            <button onClick={() => e.setImported(null)}>取消</button>
          </div>
        </div>
      )}
    </div>
  );
}
