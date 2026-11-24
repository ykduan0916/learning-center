"use client";
import { useId } from "react";

/**
 * 知识星图紧凑横幅（M2-11）。
 * 左侧展示全站真实目录统计与「进入星图」「浏览课程」动作，右侧为紧凑的知识关系节点示意。
 */
export function StarPreview({
  domains,
  courses,
  lessons,
}: {
  domains: number;
  courses: number;
  lessons: number;
}) {
  const id = useId().replaceAll(":", "");
  return (
    <section
      className="constellation-block grid gap-5 md:grid-cols-[1.35fr_1fr] items-center"
      aria-labelledby={`${id}-star-h`}
    >
      <div className="constellation-copy flex flex-col gap-3">
        <div className="constellation-head">
          <div className="flex items-center gap-2.5">
            <span className="inline-block w-2 h-2 rounded-full bg-accent" />
            <h2 id={`${id}-star-h`}>知识星图</h2>
          </div>
          <div className="flex items-center gap-2">
            <a className="ghost" href="/courses">
              浏览课程
            </a>
            <a className="ghost is-primary-ghost" href="/star-map">
              进入星图 →
            </a>
          </div>
        </div>
        <p className="star-note">
          全站 <strong>{domains}</strong> 个领域、<strong>{courses}</strong> 门课程、
          <strong>{lessons}</strong> 篇讲解。进入星图，看课程与概念之间的真实关联。
        </p>
      </div>
      <div className="constellation">
        <svg
          className="star-svg"
          viewBox="0 0 320 116"
          role="img"
          aria-label="知识星图示意：课程与概念相连"
        >
          <g className="star-links">
            <line x1="48" y1="42" x2="128" y2="26" />
            <line x1="128" y1="26" x2="216" y2="44" />
            <line x1="48" y1="42" x2="98" y2="86" />
            <line x1="98" y1="86" x2="184" y2="94" />
            <line x1="184" y1="94" x2="216" y2="44" />
            <line x1="128" y1="26" x2="98" y2="86" />
            <line x1="216" y1="44" x2="278" y2="78" />
            <line x1="184" y1="94" x2="278" y2="78" />
            <line x1="48" y1="42" x2="22" y2="82" />
            <line x1="98" y1="86" x2="22" y2="82" />
          </g>
          <g className="star-nodes">
            <circle className="course" cx="48" cy="42" r="5.5" />
            <circle className="course" cx="216" cy="44" r="5.5" />
            <circle className="course" cx="184" cy="94" r="5.5" />
            <circle className="concept" cx="128" cy="26" r="3.5" />
            <circle className="concept" cx="98" cy="86" r="3.5" />
            <circle className="concept" cx="278" cy="78" r="3.5" />
            <circle className="concept" cx="22" cy="82" r="3.5" />
          </g>
          <g className="star-labels">
            <text x="48" y="30" textAnchor="middle">
              成本口径
            </text>
            <text x="216" y="32" textAnchor="middle">
              SQL 连接
            </text>
            <text x="184" y="110" textAnchor="middle">
              需求核验
            </text>
            <text x="128" y="15" textAnchor="middle">
              分母
            </text>
          </g>
        </svg>
      </div>
    </section>
  );
}
