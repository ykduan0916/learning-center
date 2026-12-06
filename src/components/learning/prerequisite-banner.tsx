"use client";

import { useState } from "react";
import type { CourseGuidanceRef } from "@/lib/curriculum/guidance";
import { StudyStatusBadge } from "./lesson-guidance";

export function PrerequisiteCarryoverBanner({
  prerequisites,
}: {
  prerequisites: readonly CourseGuidanceRef[];
}) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed || prerequisites.length === 0) return null;

  return (
    <div
      className="lesson-prereq-banner"
      data-testid="lesson-prereq-banner"
      role="region"
      aria-label="前置课程承接"
    >
      <div className="lesson-prereq-body">
        <span className="lesson-prereq-label">这门课建立在</span>
        <ul className="lesson-prereq-list">
          {prerequisites.map((course) => (
            <li key={course.courseId}>
              <a
                href={course.href}
                className={`lesson-prereq-link is-${course.status}`}
                title={course.title}
              >
                <StudyStatusBadge
                  status={course.status}
                  label={course.statusLabel}
                  compact
                />
                <span className="lesson-prereq-title">{course.title}</span>
              </a>
            </li>
          ))}
        </ul>
        <span className="lesson-prereq-label">之上</span>
      </div>
      <button
        type="button"
        className="lesson-prereq-close"
        aria-label="关闭前置课程提示"
        onClick={() => setDismissed(true)}
      >
        ×
      </button>
    </div>
  );
}
