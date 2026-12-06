import {
  parseBridgeChapter,
  readingSections,
} from "@/lib/learning/reading-presentation";
import { getCuratedLessonRewrite } from "@/lib/learning/curated-rewrites";
import { getEngineLessonArchetypeGuide } from "@/lib/learning/course-archetype-engine";
import "./reading.css";
import { KnowledgeMarkdown } from "../knowledge/markdown";
import { CostWalkthrough } from "./cost-walkthrough";
import { NarrativeLessonContainer } from "./narrative-lesson";
import { SectionExtensionStrip } from "./lesson-guidance";
import type { RecommendedLessonRef } from "@/lib/curriculum/guidance";

export function LessonArticle({
  source,
  unitId,
  shownSummary,
  sectionBridges,
}: {
  source: string;
  unitId: string;
  shownSummary?: string;
  sectionBridges?: Record<string, RecommendedLessonRef[]>;
}) {
  const { intro, chapters } = readingSections(source, unitId);
  const curated = getCuratedLessonRewrite(unitId);
  const engineGuide = !curated ? getEngineLessonArchetypeGuide(unitId) : null;
  const rawBody = (
    <>
      {engineGuide && (
        <div
          className="nl-banner nl-engine-guide"
          data-testid="engine-archetype-banner"
        >
          <span className="nl-shape-badge">{engineGuide.shapeLabel}</span>
          <p className="nl-lede">{engineGuide.lede}</p>
          <details
            className="nl-guess"
            data-testid={`lesson-guess-${engineGuide.guessId}`}
          >
            <summary>
              <span className="nl-guess-tag">{engineGuide.guessTag}</span>
              <span>{engineGuide.guessQuestion}</span>
            </summary>
            <div className="nl-guess-body">
              <KnowledgeMarkdown source={engineGuide.guessAnswerMarkdown} />
            </div>
          </details>
        </div>
      )}
      {intro && intro !== shownSummary?.trim() && (
        <div className="lesson-intro">
          <KnowledgeMarkdown source={intro} />
        </div>
      )}
      {chapters.map((chapter, index) => {
        const bridge = parseBridgeChapter(chapter.title);
        if (bridge) {
          return (
            <section
              key={chapter.id}
              className="lesson-chapter lesson-chapter--bridge"
              aria-labelledby={chapter.id}
            >
              <details
                className={`lesson-bridge-card lesson-bridge-card--${bridge.kind}`}
                data-testid={`bridge-card-${chapter.id}`}
                data-bridge-kind={bridge.kind}
              >
                <summary className="lesson-bridge-summary">
                  <span className="lesson-bridge-head">
                    <span className="lesson-bridge-badge">{bridge.badge}</span>
                    <h2
                      id={chapter.id}
                      tabIndex={-1}
                      data-num={index + 1}
                      className="lesson-bridge-title"
                    >
                      {bridge.cleanTitle}
                    </h2>
                  </span>
                  <span className="lesson-bridge-toggle" aria-hidden="true">
                    <span className="lesson-bridge-toggle-closed">{bridge.hint}</span>
                    <span className="lesson-bridge-toggle-open">收起</span>
                  </span>
                </summary>
                <div className="lesson-bridge-body">
                  <KnowledgeMarkdown source={chapter.body} />
                  {chapter.citation && (
                    <details className="lesson-evidence">
                      <summary>核对本节出处</summary>
                      <KnowledgeMarkdown source={chapter.citation} />
                    </details>
                  )}
                </div>
              </details>
            </section>
          );
        }
        return (
          <section
            key={chapter.id}
            className="lesson-chapter"
            aria-labelledby={chapter.id}
          >
            <h2 id={chapter.id} tabIndex={-1} data-num={index + 1}>
              {chapter.title}
            </h2>
            {chapter.scopeNotes ? (
              <div className="lesson-scope">
                <ul>
                  {chapter.scopeNotes
                    .filter((n) => n.kind === "scope")
                    .map((n, i) => (
                      <li key={i}>
                        {n.label && n.label !== chapter.title && (
                          <strong>{n.label}</strong>
                        )}
                        <p>{n.text}</p>
                      </li>
                    ))}
                </ul>
                {chapter.scopeNotes.some((n) => n.kind === "source") && (
                  <details className="lesson-authoring-notes">
                    <summary>案例与编写说明</summary>
                    <ul>
                      {chapter.scopeNotes
                        .filter((n) => n.kind === "source")
                        .map((n, i) => (
                          <li key={i}>
                            {n.label && n.label !== chapter.title && (
                              <strong>{n.label}</strong>
                            )}
                            <p>{n.text}</p>
                          </li>
                        ))}
                    </ul>
                  </details>
                )}
              </div>
            ) : (
              <KnowledgeMarkdown source={chapter.body} />
            )}
            {chapter.citation && (
              <details className="lesson-evidence">
                <summary>核对本节出处</summary>
                <KnowledgeMarkdown source={chapter.citation} />
              </details>
            )}
            {unitId === "quant-cost" &&
              chapter.title === "一个具体例子：看一次完整计算" && (
                <CostWalkthrough />
              )}
            <SectionExtensionStrip items={sectionBridges?.[chapter.id]} />
          </section>
        );
      })}
    </>
  );

  return (
    <div className="learn-lesson lesson-article">
      {curated ? (
        <NarrativeLessonContainer rewrite={curated} rawChildren={rawBody} />
      ) : (
        rawBody
      )}
    </div>
  );
}

export function LessonContents({
  source,
  unitId = "",
  sectionBridges,
  extensionCount = 0,
}: {
  source: string;
  unitId?: string;
  sectionBridges?: Record<string, RecommendedLessonRef[]>;
  extensionCount?: number;
}) {
  const curated = getCuratedLessonRewrite(unitId);
  const chapters = curated
    ? curated.chapters
    : readingSections(source, unitId).chapters;
  return (
    <nav aria-label="本节目录" className="lesson-toc">
      <ol>
        {chapters.map((chapter) => {
          const hasExt =
            !curated && (sectionBridges?.[chapter.id]?.length ?? 0) > 0;
          return (
            <li key={chapter.id}>
              <a href={`#${chapter.id}`}>
                <span>{chapter.title}</span>
                {hasExt && (
                  <span
                    className="lesson-toc-ext-dot"
                    title="含跨单元延伸"
                    aria-label="含跨单元延伸"
                  />
                )}
              </a>
            </li>
          );
        })}
      </ol>
      {extensionCount > 0 && (
        <a href="#lesson-extensions" className="lesson-toc-ext-anchor">
          本节延伸（{extensionCount}）
        </a>
      )}
    </nav>
  );
}
