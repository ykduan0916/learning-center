"use client";
import {
  useState,
  useEffect,
  useId,
  type CSSProperties,
  type MouseEvent,
} from "react";
import type { Pathway } from "@/lib/pathways/catalog";
import {
  contentDomains,
  DOMAIN_TIER_META,
  type DomainTier,
} from "@/lib/content-pipeline/domains";
import { domainColor } from "@/lib/star-map/model";
import {
  courseTrack,
  tracksInDomain,
  trackById,
} from "@/lib/curriculum/tracks";
import { FilterRail } from "@/components/ui/primitives";
import { OutcomeSliceHub } from "@/components/learning/outcome-slice-hub";
import {
  FLAGSHIP_LABS,
  getFlagshipLabByCourseId,
} from "@/lib/learning/flagship-labs";

export function CourseLibrary({
  paths,
  compact = false,
  initialDomain = "",
  initialQuery = "",
  initialTrack = "",
}: {
  paths: Pathway[];
  compact?: boolean;
  initialDomain?: string;
  initialQuery?: string;
  initialTrack?: string;
}) {
  const [domain, setDomain] = useState(initialDomain),
    [query, setQuery] = useState(initialQuery),
    [track, setTrack] = useState(initialTrack),
    [domainsOpen, setDomainsOpen] = useState(false);
  const domainListId = useId();
  useEffect(() => {
    const restore = () => {
      const p = new URLSearchParams(location.search);
      setDomain(p.get("domain") || "");
      setQuery(p.get("q") || "");
      setTrack(p.get("track") || "");
    };
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [initialDomain]);
  function filter(nextDomain: string, nextQuery: string, nextTrack = "") {
    setDomain(nextDomain);
    setQuery(nextQuery);
    setTrack(nextTrack);
    setDomainsOpen(false);
    const url = new URL(location.href);
    for (const [k, v] of Object.entries({
      domain: nextDomain,
      q: nextQuery,
      track: nextTrack,
    }))
      v ? url.searchParams.set(k, v) : url.searchParams.delete(k);
    history.replaceState(
      { ...(window.history.state ?? {}), __NA: true },
      "",
      url,
    );
  }
  function onDomainLinkClick(
    e: MouseEvent<HTMLAnchorElement>,
    nextDomain: string,
  ) {
    if (
      e.defaultPrevented ||
      e.button !== 0 ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey
    )
      return;
    e.preventDefault();
    filter(nextDomain, query);
  }
  const domainTracks = tracksInDomain(domain),
    availableTracks = domainTracks.filter((t) => t.courseIds.length);
  const selectedTrack = trackById(track);
  const chosen = paths.filter(
    (p) =>
      (!domain || p.course?.domainId === domain) &&
      (!track || p.course?.trackId === track) &&
      (!query.trim() ||
        `${p.title} ${p.domain} ${p.keywords.join(" ")} ${p.course ? courseTrack(p.course)?.title : ""} ${p.lessons.map((l) => `${l.title} ${l.concepts?.join(" ") ?? ""}`).join(" ")}`
          .toLowerCase()
          .includes(query.trim().toLowerCase())),
  );
  const visible =
    compact && !domain && !query
      ? chosen.filter((p) => p.course?.tier === 0).slice(0, 6)
      : chosen;
  const overview = !compact && !domain && !query.trim();
  const groups =
    domain && !track && !query.trim()
      ? availableTracks.map((t) => ({
          id: t.id,
          title: t.title,
          paths: visible.filter((p) => p.course?.trackId === t.id),
        }))
      : [{ id: "results", title: selectedTrack?.title || "", paths: visible }];
  return (
    <section
      className="curriculum-library"
      aria-labelledby="course-library-title"
    >
      <div className="course-library-heading">
        <div>
          <h2 id="course-library-title">
            {compact ? "课程与领域" : "全部课程"}
          </h2>
          {!compact && (
            <p className="course-library-subtitle">
              共 {contentDomains.length} 个领域 · {paths.length} 门课程 · 按方向与起点诊断进入学习
            </p>
          )}
        </div>
        {compact ? (
          <a href="/courses">浏览 {contentDomains.length} 个领域</a>
        ) : (
          <label className="course-search">
            <span>搜索课程</span>
            <input
              type="search"
              value={query}
              onChange={(e) => filter(domain, e.target.value, track)}
              placeholder="前端、量化、客户研究…"
              name="course-search"
              autoComplete="off"
            />
          </label>
        )}
      </div>
      <button
        type="button"
        className="course-mobile-domain"
        aria-expanded={domainsOpen}
        aria-controls={domainListId}
        onClick={() => setDomainsOpen(!domainsOpen)}
      >
        <span>
          {contentDomains.find((d) => d.id === domain)?.title || "全部领域"}
        </span>
        <span>{domainsOpen ? "收起领域 ↑" : "切换领域 ↓"}</span>
      </button>
      <FilterRail
        id={domainListId}
        className={`course-domain-list${domainsOpen ? " is-open" : ""}`}
        ariaLabel="按领域浏览"
      >
        <button
          type="button"
          aria-pressed={!domain}
          onClick={() => filter("", query)}
        >
          全部领域
        </button>
        {contentDomains.map((d) => (
          <button
            key={d.id}
            type="button"
            aria-pressed={domain === d.id}
            onClick={() => filter(d.id, query)}
          >
            <i style={{ background: domainColor(d.id) }} aria-hidden="true" />
            {d.title}
          </button>
        ))}
      </FilterRail>
      {domain && (
        <label className="course-mobile-track">
          学习方向
          <select
            aria-label="筛选学习方向"
            value={track}
            onChange={(e) => filter(domain, query, e.target.value)}
          >
            <option value="">全部方向</option>
            {availableTracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} · {t.courseIds.length} 门
              </option>
            ))}
          </select>
        </label>
      )}
      {domain && (
        <nav className="course-track-list" aria-label="按学习方向浏览">
          <button
            type="button"
            aria-pressed={!track}
            onClick={() => filter(domain, query)}
          >
            全部方向
          </button>
          {availableTracks.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={track === t.id}
              onClick={() => filter(domain, query, t.id)}
            >
              {t.title}
              <span>{t.courseIds.length} 门</span>
            </button>
          ))}
        </nav>
      )}
      {overview ? (
        <div className="course-domain-tiered" data-testid="courses-domain-tiers">
          {(["core", "professional", "deferred"] as DomainTier[]).map((tier) => {
            const tierDomains = contentDomains.filter((d) => d.tier === tier);
            const meta = DOMAIN_TIER_META[tier];
            return (
              <section
                key={tier}
                className={`course-tier-section is-tier-${tier}`}
                data-testid={`course-tier-${tier}`}
                aria-label={meta.label}
              >
                <div className="course-tier-head">
                  <div>
                    <div className="course-tier-title-row">
                      <h3>{meta.label}</h3>
                      <span className={`course-tier-badge is-${tier}`}>
                        {meta.shortLabel} · {tierDomains.length} 领域
                      </span>
                    </div>
                    <p>{meta.description}</p>
                  </div>
                  {tier === "core" && (
                    <a href="/updates" className="course-tier-link">
                      查看权威增量动态 →
                    </a>
                  )}
                </div>
                <div className="course-domain-overview">
                  {tierDomains.map((d) => {
                    const group = paths.filter((p) => p.course?.domainId === d.id);
                    const totalUnits = group.reduce(
                      (n, p) => n + p.lessons.length,
                      0,
                    );
                    return (
                      <article
                        key={d.id}
                        className={tier === "core" ? "is-featured-domain" : ""}
                        style={
                          {
                            "--course-color": domainColor(d.id),
                          } as CSSProperties
                        }
                      >
                        <a
                          className="course-domain-entry"
                          href={`/courses?domain=${d.id}`}
                          onClick={(e) => onDomainLinkClick(e, d.id)}
                        >
                          <div className="course-domain-head">
                            <span
                              className="course-domain-dot"
                              style={{ background: domainColor(d.id) }}
                              aria-hidden="true"
                            />
                            <h3>{d.title}</h3>
                          </div>
                          <span className="course-domain-meta">
                            {group.length} 门课程 · {totalUnits} 个单元
                          </span>
                        </a>
                        <ul>
                          {group.slice(0, 3).map((p) => (
                            <li key={p.id}>
                              <a href={`/explore/${p.id}`}>{p.title}</a>
                            </li>
                          ))}
                        </ul>
                        <a
                          href={`/courses?domain=${d.id}`}
                          className="course-domain-browse"
                          onClick={(e) => onDomainLinkClick(e, d.id)}
                        >
                          <span>查看方向与课程</span>
                          <span aria-hidden="true">→</span>
                        </a>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        groups.map((group) => (
          <section
            className="course-track-section"
            key={group.id}
            aria-label={group.title || "课程结果"}
          >
            {group.title && (
              <div className="course-track-heading">
                <h3>{group.title}</h3>
                <span>{group.paths.length} 门课程</span>
              </div>
            )}
            <div className="course-catalog-grid">
              {group.paths.map((p) => (
                <a
                  className="curriculum-course"
                  href={`/explore/${p.id}`}
                  key={p.id}
                  style={
                    {
                      "--course-color": domainColor(
                        p.course?.domainId || p.domain,
                      ),
                    } as CSSProperties
                  }
                >
                  <div
                    className="course-card-rail"
                    style={{
                      background: `linear-gradient(90deg, var(--course-color), transparent)`,
                    }}
                    aria-hidden="true"
                  />
                  <div className="course-card-copy">
                    <div className="course-card-top">
                      <span className="course-domain-name">
                        {p.course ? courseTrack(p.course)?.title : p.domain}
                      </span>
                      <span className="course-card-badges">
                        {getFlagshipLabByCourseId(p.id) && (
                          <span className="course-lab-pill">含交互实验室</span>
                        )}
                        <span className="course-unit-pill">
                          {p.lessons.length} 单元
                        </span>
                      </span>
                    </div>
                    <h3>{p.title}</h3>
                    <p className="course-result">{p.outcome}</p>
                    <ol>
                      {p.course?.modules.map((m) => (
                        <li key={m.id}>{m.title}</li>
                      )) ?? p.lessons.map((l) => <li key={l.id}>{l.title}</li>)}
                    </ol>
                    <span className="course-card-action">
                      <span>{p.lessons.length} 个学习单元</span>
                      <span>进入课程 →</span>
                    </span>
                  </div>
                </a>
              ))}
            </div>
          </section>
        ))
      )}
      {!overview && !visible.length && (
        <p role="status" className="course-empty-status">
          没有找到相符课程。<a href="/routes">也可以编排自己的学习路线</a>。
        </p>
      )}
      {!compact && (
        <section
          className="course-flagship-labs"
          aria-labelledby="course-flagship-labs-title"
          data-testid="courses-flagship-labs"
        >
          <div className="course-flagship-head">
            <div>
              <h2 id="course-flagship-labs-title">
                核心领域 · 交互实战实验室（{FLAGSHIP_LABS.length} 套）
              </h2>
              <p>
                零门槛挑一个方向直接动手调参验证直觉，探索完一键带入练习工作区运行 SQL / Python
                并沉淀学习记录
              </p>
            </div>
          </div>
          <div className="course-flagship-grid">
            {FLAGSHIP_LABS.map((lab) => (
              <a
                key={lab.unitId}
                href={`/learn/topics/${lab.unitId}`}
                className="course-flagship-card"
                data-testid={`flagship-entry-${lab.kind}`}
              >
                <div className="course-flagship-meta">
                  <span className="course-flagship-domain">
                    <i
                      style={{ background: lab.accentColor }}
                      aria-hidden="true"
                    />
                    {lab.domainTitle}
                  </span>
                  <span className="course-lab-pill">{lab.badge}</span>
                </div>
                <h3>{lab.shortTitle}</h3>
                <span className="course-flagship-cta">进入交互实验室 →</span>
              </a>
            ))}
          </div>
        </section>
      )}
      {!compact && <OutcomeSliceHub surface="courses" activeDomain={domain} />}
      {!!domainTracks.some((t) => !t.courseIds.length) && (
        <details className="course-direction-gaps">
          <summary>
            尚未覆盖的学习方向（
            {domainTracks.filter((t) => !t.courseIds.length).length}）
          </summary>
          <ul>
            {domainTracks
              .filter((t) => !t.courseIds.length)
              .map((t) => (
                <li key={t.id}>
                  <strong>{t.title}</strong>
                  <p>{t.scope}</p>
                </li>
              ))}
          </ul>
        </details>
      )}
    </section>
  );
}
