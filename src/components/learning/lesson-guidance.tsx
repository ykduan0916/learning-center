import type {
  CourseAfterGuidance,
  CourseGuidanceRef,
  ReadingGuidance,
  RecommendedLessonRef,
  StudyStatus,
} from "@/lib/curriculum/guidance";

/**
 * 三态学习状态指示器（未学 ○ / 学过 ◐ / 已学完 ✓）。
 * 不只依赖颜色：使用清晰几何图形 + 文字深浅 + 读屏文本。
 */
export function StudyStatusBadge({
  status,
  label,
  compact = false,
}: {
  status: StudyStatus;
  label: string;
  compact?: boolean;
}) {
  return (
    <span
      className={`study-status-badge is-${status}${compact ? " is-compact" : ""}`}
      data-study-status={status}
    >
      <svg
        className="study-status-icon"
        width="14"
        height="14"
        viewBox="0 0 14 14"
        aria-hidden="true"
        focusable="false"
      >
        {status === "unstarted" && (
          <circle
            cx="7"
            cy="7"
            r="5.25"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
          />
        )}
        {status === "in_progress" && (
          <>
            <circle
              cx="7"
              cy="7"
              r="5.25"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
            />
            <path d="M7 1.75 A5.25 5.25 0 0 0 7 12.25 Z" fill="currentColor" />
          </>
        )}
        {status === "completed" && (
          <>
            <circle cx="7" cy="7" r="6" fill="currentColor" />
            <path
              d="M4.2 7.2 L6.1 9.1 L9.9 5.1"
              fill="none"
              stroke="var(--panel, #fff)"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}
      </svg>
      <span className={compact ? "study-sr-only" : "study-status-text"}>
        {label}
      </span>
    </span>
  );
}

/** 小节末尾的一行轻量延伸推荐（只呈现目标位置、领域与学习状态，不显示理由或类型标签）。 */
export function SectionExtensionStrip({
  items,
}: {
  items?: readonly RecommendedLessonRef[];
}) {
  if (!items || items.length === 0) return null;

  return (
    <aside
      className="lesson-section-extensions"
      data-testid="section-extension-strip"
      aria-label="本小节跨单元延伸"
    >
      <ul className="lesson-section-ext-list">
        {items.map((item) => {
          const fullTitle = item.targetSectionTitle
            ? `${item.targetLessonTitle} · ${item.targetSectionTitle}`
            : item.targetLessonTitle;
          return (
            <li key={item.id}>
              <a
                href={item.href}
                className={`lesson-section-ext-link is-${item.status}`}
                data-study-status={item.status}
                title={`${item.targetCourseTitle} / ${fullTitle}`}
              >
                <StudyStatusBadge
                  status={item.status}
                  label={item.statusLabel}
                  compact
                />
                <span className="lesson-section-ext-target">
                  <span className="lesson-section-ext-lesson">
                    {item.targetLessonTitle}
                  </span>
                  {item.targetSectionTitle && (
                    <span className="lesson-section-ext-sec">
                      {item.targetSectionTitle}
                    </span>
                  )}
                </span>
                <span className="lesson-section-ext-meta">
                  <span className="lesson-domain-chip">
                    <span
                      className="lesson-domain-dot"
                      style={{ backgroundColor: item.domainColor }}
                      aria-hidden="true"
                    />
                    {item.domainTitle}
                  </span>
                  <span className="lesson-status-pill">{item.statusLabel}</span>
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}

function CourseCard({ course }: { course: CourseGuidanceRef }) {
  return (
    <a
      href={course.href}
      className={`guidance-card is-${course.status}`}
      data-study-status={course.status}
      title={course.title}
    >
      <div className="guidance-card-top">
        <span className="lesson-domain-chip">
          <span
            className="lesson-domain-dot"
            style={{ backgroundColor: course.domainColor }}
            aria-hidden="true"
          />
          {course.domainTitle}
        </span>
        <StudyStatusBadge status={course.status} label={course.statusLabel} />
      </div>
      <div className="guidance-card-title">{course.title}</div>
    </a>
  );
}

function ExtensionCard({ item }: { item: RecommendedLessonRef }) {
  const fullTitle = item.targetSectionTitle
    ? `${item.targetCourseTitle} · ${item.targetLessonTitle} · ${item.targetSectionTitle}`
    : `${item.targetCourseTitle} · ${item.targetLessonTitle}`;
  return (
    <a
      href={item.href}
      className={`guidance-card is-${item.status}`}
      data-study-status={item.status}
      data-testid="lesson-extension-card"
      title={fullTitle}
    >
      <div className="guidance-card-top">
        <span className="lesson-domain-chip">
          <span
            className="lesson-domain-dot"
            style={{ backgroundColor: item.domainColor }}
            aria-hidden="true"
          />
          {item.domainTitle}
        </span>
        <StudyStatusBadge status={item.status} label={item.statusLabel} />
      </div>
      <div className="guidance-card-title">{item.targetLessonTitle}</div>
      {item.targetSectionTitle ? (
        <div className="guidance-card-sub">{item.targetSectionTitle}</div>
      ) : (
        <div className="guidance-card-sub">{item.targetCourseTitle}</div>
      )}
    </a>
  );
}

/** 阅读页底部三层「继续学习」区块（位于「读完了，动手试一次」之后）。 */
export function LessonContinueSection({
  guidance,
}: {
  guidance: ReadingGuidance | null;
}) {
  if (!guidance) return null;
  const { sequence, progression, bridges } = guidance;
  const hasProgression =
    progression.nextCourses.length > 0 ||
    progression.sameTrackAlternatives.length > 0;
  const hasBridges = bridges.summary.length > 0;

  return (
    <section
      id="lesson-continue-learning"
      className="lesson-continue"
      data-testid="lesson-continue-section"
      aria-label="继续学习"
    >
      <nav className="lesson-course-next" aria-label="课程前后单元">
        {sequence.prev ? (
          <a
            href={sequence.prev.href}
            className={`is-${sequence.prev.status}`}
            data-study-status={sequence.prev.status}
          >
            <small className="lesson-seq-head">
              <span>上一节</span>
              <StudyStatusBadge
                status={sequence.prev.status}
                label={sequence.prev.statusLabel}
              />
            </small>
            <span className="lesson-seq-title">{sequence.prev.title}</span>
          </a>
        ) : (
          <a href={sequence.courseHref}>
            <small>回到课程</small>
            <span className="lesson-seq-title">{sequence.courseTitle}</span>
          </a>
        )}
        {sequence.next ? (
          <a
            href={sequence.next.href}
            className={`is-${sequence.next.status}`}
            data-study-status={sequence.next.status}
          >
            <small className="lesson-seq-head">
              <span>下一节</span>
              <StudyStatusBadge
                status={sequence.next.status}
                label={sequence.next.statusLabel}
              />
            </small>
            <span className="lesson-seq-title">{sequence.next.title}</span>
          </a>
        ) : (
          <a href={sequence.courseHref}>
            <small>本课最后一节</small>
            <span className="lesson-seq-title">回到课程目录</span>
          </a>
        )}
      </nav>

      {hasProgression && (
        <div
          className="lesson-guidance-group"
          data-testid="lesson-progression-group"
        >
          <h3 className="lesson-guidance-heading">
            {progression.nextCourses.length > 0 ? "进阶下一门" : "同方向其他课"}
          </h3>
          <div className="lesson-guidance-grid">
            {(progression.nextCourses.length > 0
              ? progression.nextCourses
              : progression.sameTrackAlternatives
            ).map((course) => (
              <CourseCard key={course.courseId} course={course} />
            ))}
          </div>
        </div>
      )}

      {hasBridges && (
        <div
          id="lesson-extensions"
          className="lesson-guidance-group"
          data-testid="lesson-extensions-group"
        >
          <h3 className="lesson-guidance-heading">跨单元延伸</h3>
          <div className="lesson-guidance-grid">
            {bridges.summary.map((item) => (
              <ExtensionCard key={item.id} item={item} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/** 课程页「学完这门课之后」对称区块（进阶下一门 + 延伸相关课，按课去重）。 */
export function CourseAfterSection({
  afterGuidance,
}: {
  afterGuidance?: CourseAfterGuidance;
}) {
  if (
    !afterGuidance ||
    (afterGuidance.nextCourses.length === 0 &&
      afterGuidance.relatedCourses.length === 0)
  ) {
    return null;
  }

  return (
    <section
      className="course-after-guidance"
      data-testid="course-after-guidance"
      aria-labelledby="course-after-title"
    >
      <h3 id="course-after-title">学完这门课之后</h3>
      {afterGuidance.nextCourses.length > 0 && (
        <div className="course-after-group">
          <p className="course-after-sub">进阶下一门</p>
          <div className="course-after-list">
            {afterGuidance.nextCourses.map((c) => (
              <a
                key={c.courseId}
                href={c.href}
                className={`course-after-item is-${c.status}`}
                data-study-status={c.status}
                title={c.title}
              >
                <span className="course-after-main">
                  <StudyStatusBadge
                    status={c.status}
                    label={c.statusLabel}
                    compact
                  />
                  <span className="course-after-title">{c.title}</span>
                </span>
                <span className="course-after-meta">
                  <span className="lesson-domain-chip">
                    <span
                      className="lesson-domain-dot"
                      style={{ backgroundColor: c.domainColor }}
                      aria-hidden="true"
                    />
                    {c.domainTitle}
                  </span>
                  <span className="lesson-status-pill">{c.statusLabel}</span>
                </span>
              </a>
            ))}
          </div>
        </div>
      )}
      {afterGuidance.relatedCourses.length > 0 && (
        <div className="course-after-group">
          <p className="course-after-sub">跨单元延伸</p>
          <div className="course-after-list">
            {afterGuidance.relatedCourses.map((c) => (
              <a
                key={c.courseId}
                href={c.href}
                className={`course-after-item is-${c.status}`}
                data-study-status={c.status}
                title={c.title}
              >
                <span className="course-after-main">
                  <StudyStatusBadge
                    status={c.status}
                    label={c.statusLabel}
                    compact
                  />
                  <span className="course-after-title">{c.title}</span>
                </span>
                <span className="course-after-meta">
                  <span className="lesson-domain-chip">
                    <span
                      className="lesson-domain-dot"
                      style={{ backgroundColor: c.domainColor }}
                      aria-hidden="true"
                    />
                    {c.domainTitle}
                  </span>
                  <span className="lesson-status-pill">{c.statusLabel}</span>
                </span>
              </a>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
