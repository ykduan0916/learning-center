import type { LearningSnapshot } from "@/lib/learning/schema";
import { materialPresentation } from "@/lib/learning/reading-presentation";
import { teachingLink } from "@/lib/learning/units";
import "./reading.css";

export function LessonReferences({
  materials,
}: {
  materials: LearningSnapshot["materials"];
}) {
  return (
    <details className="lesson-references">
      <summary>
        参考资料 <span>{materials.length} 份</span>
      </summary>

      <ol className="lesson-reference-list">
        {materials.map((m) => {
          const info = materialPresentation(m),
            link = teachingLink(m.url);
          return (
            <li key={m.id}>
              <a href={link.href} target="_blank" rel="noopener noreferrer">
                {m.title}
                <span className="visually-hidden">（新标签页）</span>
              </a>
              <div className="lesson-reference-meta">
                <span>{m.author}</span>
                <span>核对于 {m.checkedAt}</span>
                <span>{info.access}</span>
              </div>
              <p>{info.use}</p>
              {info.locator && (
                <details className="lesson-reference-location">
                  <summary>查看阅读位置</summary>
                  {info.locator && <p>{info.locator}</p>}
                </details>
              )}
            </li>
          );
        })}
      </ol>
    </details>
  );
}
