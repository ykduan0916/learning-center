"use client";
import type { LearnerProfile } from "@/lib/profile-schema";
const entries = [
  ["goal", "明确目标", "已经有想学懂的主题"],
  ["materials", "整理资料", "资料很多，想理出顺序"],
  ["explore", "探索方向", "还在找值得投入的方向"],
] as const;
const motives = [
  ["work", "解决工作中的问题"],
  ["future", "发展或转向"],
  ["interest", "纯粹感兴趣"],
  ["organize", "整理已有资料"],
  ["unknown", "暂不确定"],
] as const;
export function ProfileFields({
  profile,
  update,
  section,
}: {
  profile: LearnerProfile;
  section: "goal" | "conditions" | "motives";
  update: (patch: Partial<LearnerProfile>) => void;
}) {
  return (
    <>
      {section === "goal" && (
        <section id="starting" className="form-section compact-entry">
          <details>
            <summary>
              当前入口：
              {entries.find(([value]) => value === profile.entry)?.[1] ||
                "暂不选择"}
            </summary>

            <div className="entry-options" role="group" aria-label="当前入口">
              {entries.map(([value, title]) => (
                <button
                  type="button"
                  aria-pressed={profile.entry === value}
                  key={value}
                  onClick={() => update({ entry: value })}
                >
                  <strong>{title}</strong>
                </button>
              ))}
            </div>
            <button
              className="text-button optional-clear"
              onClick={() => update({ entry: null })}
            >
              暂不选择
            </button>
          </details>
        </section>
      )}
      {section === "motives" && (
        <section id="background" className="form-section">
          <fieldset>
            <legend>学习动机（可多选）</legend>
            <div className="chips">
              {motives.map(([value, label]) => (
                <label key={value}>
                  <input
                    type="checkbox"
                    name="motives"
                    value={value}
                    checked={profile.motives.includes(value)}
                    onChange={(e) =>
                      update({
                        motives: e.target.checked
                          ? [...profile.motives, value]
                          : profile.motives.filter((m) => m !== value),
                      })
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        </section>
      )}
      {section === "goal" && (
        <section id="goal" className="form-section">
          <h2>最近想学懂或做到什么</h2>
          <label>
            想了解的主题
            <input
              name="goalTopic"
              autoComplete="off"
              value={profile.goal.topic}
              onChange={(e) =>
                update({ goal: { ...profile.goal, topic: e.target.value } })
              }
              maxLength={200}
              placeholder="例如：财报分析、Agent、本体建模、销售谈判"
            />
          </label>
          <label>
            学了以后，你希望能做什么
            <textarea
              name="goalOutcome"
              autoComplete="off"
              value={profile.goal.outcome}
              onChange={(e) =>
                update({ goal: { ...profile.goal, outcome: e.target.value } })
              }
              maxLength={1000}
              rows={3}
              placeholder="例如：面对一家陌生公司，能说清它靠什么赚钱，以及哪些风险值得继续查。"
            />
          </label>
          <label>
            主题熟悉度（自评）
            <select
              name="familiarity"
              value={profile.goal.familiarity ?? ""}
              onChange={(e) =>
                update({
                  goal: {
                    ...profile.goal,
                    familiarity:
                      (e.target
                        .value as LearnerProfile["goal"]["familiarity"]) ||
                      null,
                  },
                })
              }
            >
              <option value="">尚不清楚 / 暂不填写</option>
              <option value="new">还未接触</option>
              <option value="read">看过，但不太熟悉</option>
              <option value="used">实际用过</option>
              <option value="deeper">比较熟悉，想继续深入</option>
            </select>
          </label>
        </section>
      )}
      {section === "conditions" && (
        <section id="conditions" className="form-section">
          <h2>给现实中的时间留点余地</h2>
          <div className="two-columns">
            <label>
              每周大约能投入多少分钟
              <input
                name="weeklyMinutes"
                inputMode="numeric"
                autoComplete="off"
                type="number"
                min={0}
                max={10080}
                value={profile.weeklyMinutes ?? ""}
                onChange={(e) =>
                  update({
                    weeklyMinutes:
                      e.target.value === "" ? null : Number(e.target.value),
                  })
                }
                placeholder="不确定可以留空"
              />
            </label>
            <label>
              比较适合的学习节奏
              <select
                name="sessionStyle"
                value={profile.sessionStyle ?? ""}
                onChange={(e) =>
                  update({
                    sessionStyle:
                      (e.target.value as LearnerProfile["sessionStyle"]) ||
                      null,
                  })
                }
              >
                <option value="">尚不确定</option>
                <option value="short">利用零碎时间</option>
                <option value="focused">留一段完整时间</option>
                <option value="flexible">随当天安排</option>
              </select>
            </label>
          </div>
          <label>
            准备从哪些资料开始
            <select
              name="materials"
              value={profile.materials ?? ""}
              onChange={(e) =>
                update({
                  materials:
                    (e.target.value as LearnerProfile["materials"]) || null,
                })
              }
            >
              <option value="">稍后再决定</option>
              <option value="own">已有自己的资料</option>
              <option value="provided">希望帮我寻找材料</option>
              <option value="both">两种结合</option>
            </select>
          </label>
          <details>
            <summary>补充语言、设备或访问条件</summary>
            <label>
              有哪些需要考虑的条件
              <textarea
                name="conditions"
                autoComplete="off"
                value={profile.conditions}
                onChange={(e) => update({ conditions: e.target.value })}
                maxLength={1000}
                rows={3}
                placeholder="例如：主要用手机；英文可以读；优先免费材料。"
              />
            </label>
          </details>
        </section>
      )}
    </>
  );
}
