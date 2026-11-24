"use client";
import { navigate } from "@/components/site-navigation";
import { useEffect, useRef } from "react";
import type {
  GoalReference,
  LearningEntry,
  UnitId,
} from "@/lib/learning/schema";
import { useLearningWrite } from "../learning/use-learning-write";
import { WriteFeedback } from "../learning/shared";
export function StartLesson({
  userId,
  unitId,
  goal = null,
  path,
  entry,
  auto = false,
  label = "开始学习",
}: {
  userId: string;
  unitId: UnitId;
  goal?: GoalReference | null;
  path?: { routeId: string; version: number };
  entry?: LearningEntry;
  auto?: boolean;
  label?: string;
}) {
  const write = useLearningWrite(
      userId,
      `start:${path?.routeId || "single"}:${unitId}`,
      async (r) => {
        navigate(`/learn/session/${r.id}`);
      },
    ),
    started = useRef(false);
  function begin() {
    write.execute({
      type: "start",
      id: crypto.randomUUID(),
      unitId,
      goalId: goal?.id || null,
      goalFingerprint: goal?.fingerprint || null,
      acknowledgeInternal: true,
      ...(path ? { path } : {}),
    });
  }
  useEffect(() => {
    if (auto && !started.current) {
      started.current = true;
      if (entry) navigate(`/learn/session/${entry.id}`);
      else begin();
    }
  }, [auto]);
  return (
    <div className="study-start-action">
      {entry ? (
        <a className="study-primary" href={`/learn/session/${entry.id}`}>
          {entry.archived ? "查看并恢复记录" : "继续这节学习"}
        </a>
      ) : (
        <button
          type="button"
          className="study-primary"
          disabled={write.busy || !!write.pending || write.expired}
          onClick={begin}
        >
          {write.busy ? "正在打开学习内容…" : label}
        </button>
      )}
      <WriteFeedback write={write} />
    </div>
  );
}
