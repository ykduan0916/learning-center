import {
  knowledgeHref,
  graphNodeHref,
  activeNodeTier,
  type CloudLens,
  type CloudNodeSignal,
  type KnowledgeGraph,
  type GraphNode,
} from "@/lib/star-map/model";
import { relationLabels } from "@/lib/knowledge/schema";

const TIER_LABELS = {
  1: "T1 核心焦点",
  2: "T2 主干节点",
  3: "T3 常规节点",
  4: "T4 细分概念",
} as const;

const STATUS_LABELS = {
  blocker: "卡点 / 待解问题",
  active: "正在学习",
  noted: "已留笔记/记忆",
  idle: "待探索",
} as const;

export function KnowledgeDetail({
  graph,
  selected,
  cloudSignal,
  lens = "structure",
  onNavigate,
  onLocate,
  onClose,
}: {
  graph: KnowledgeGraph;
  selected: GraphNode;
  cloudSignal?: CloudNodeSignal;
  lens?: CloudLens;
  onNavigate: (id: string) => void;
  onLocate: (id: string) => void;
  onClose: () => void;
}) {
  const relations = graph.relations.filter(
    (r) => r.fromId === selected.id || r.toId === selected.id,
  );
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const tier = activeNodeTier(cloudSignal, lens);
  const status = cloudSignal?.status ?? "idle";

  return (
    <aside
      className="sgm-detail"
      data-scene-ui
      aria-labelledby="sgm-detail-title"
    >
      <header>
        <span>
          {graph.domains.find((d) => d.id === selected.domainId)?.title ??
            "所在领域"}
        </span>
        <button type="button" aria-label="关闭知识联系" onClick={onClose}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4.25 4.25l7.5 7.5M11.75 4.25l-7.5 7.5" />
          </svg>
        </button>
      </header>
      <div className="sgm-detail-scroll">
        <h2 id="sgm-detail-title" tabIndex={-1}>
          {selected.title}
        </h2>
        {selected.summary && <p>{selected.summary}</p>}
        <div className="sgm-facts">
          <span>
            {selected.kind === "course"
              ? "课程结构"
              : selected.publicLesson
                ? `版本 ${selected.publicLesson.version}`
                : selected.noteLength
                  ? "已留笔记"
                  : "尚无笔记"}
          </span>
          <span>{selected.sourceCount} 份来源</span>
        </div>
        {cloudSignal && (
          <div className="sgm-cloud-evidence" data-cloud-status={status}>
            <div className="sgm-cloud-badges">
              <span className="sgm-tier-badge">{TIER_LABELS[tier]}</span>
              <span className={`sgm-status-badge is-${status}`}>
                {STATUS_LABELS[status]}
              </span>
              {cloudSignal.masteryBandLabel && (
                <span className="sgm-tier-badge" data-mastery-band={cloudSignal.masteryBand}>
                  掌握估计：{cloudSignal.masteryBandLabel}
                </span>
              )}
              {cloudSignal.auditBadge && (
                <span className="sgm-tier-badge">
                  {cloudSignal.auditBadge}
                </span>
              )}
            </div>
            {cloudSignal.reusableKpTitle && (
              <p className="sgm-cloud-subreason">
                跨课唯一知识点：{cloudSignal.reusableKpTitle}
              </p>
            )}
            {cloudSignal.cognitiveInvariantTitle && (
              <p className="sgm-cloud-subreason">
                底层认知不变量（L6 Core 共鸣维）：{cloudSignal.cognitiveInvariantId} ·{" "}
                {cloudSignal.cognitiveInvariantTitle}
              </p>
            )}
            {cloudSignal.causalSupportHint && (
              <p className="sgm-cloud-subreason">
                {cloudSignal.causalSupportHint}
              </p>
            )}
            {cloudSignal.primaryExternalMaterial && (
              <p className="sgm-cloud-subreason">
                公开好课带学定位：
                <a
                  href={cloudSignal.primaryExternalMaterial.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {cloudSignal.primaryExternalMaterial.title}（{cloudSignal.primaryExternalMaterial.locator}）↗
                </a>
              </p>
            )}
            <p className="sgm-cloud-reason">
              <strong>
                {lens === "cognitive" ? "状态依据：" : "词云权重依据："}
              </strong>
              {lens === "cognitive"
                ? cloudSignal.cognitiveReason
                : cloudSignal.structureReason}
            </p>
            {lens === "structure" && status !== "idle" && (
              <p className="sgm-cloud-subreason">
                个人状态：{cloudSignal.cognitiveReason}
              </p>
            )}
            {cloudSignal.crossCourseCount > 1 &&
              cloudSignal.sharedLessons.length > 1 && (
                <div className="sgm-shared-lessons">
                  <small>
                    跨 {cloudSignal.crossCourseCount} 处课程单元复用：
                  </small>
                  <div className="sgm-shared-links">
                    {cloudSignal.sharedLessons.slice(0, 4).map((ref) => {
                      const targetNode = nodes.get(ref.nodeId);
                      if (!targetNode) return null;
                      return (
                        <a
                          key={ref.nodeId}
                          href={graphNodeHref(targetNode)}
                          onClick={() => onNavigate(ref.nodeId)}
                        >
                          {ref.title}
                        </a>
                      );
                    })}
                  </div>
                </div>
              )}
          </div>
        )}
        <a
          className="sgm-read"
          href={graphNodeHref(selected)}
          onClick={() => onNavigate(selected.id)}
        >
          {selected.kind === "course"
            ? "查看完整课程"
            : selected.publicLesson
              ? "阅读站内讲解"
              : "阅读正文与笔记"}
        </a>
        {!selected.publicLesson && selected.kind !== "course" && (
          <a
            className="sgm-manage"
            href={knowledgeHref(selected.id, "connections")}
            onClick={() => onNavigate(selected.id)}
          >
            查看来源 / 编辑关系
          </a>
        )}
        {selected.learning && (
          <a
            className="sgm-read is-secondary"
            href={`/learn/session/${selected.learning.recordId}`}
          >
            继续我的学习记录 →
          </a>
        )}
        {selected.linkedNotes && selected.linkedNotes.length > 0 && (
          <div className="sgm-linked-notes">
            <h3>我关联的私人笔记（{selected.linkedNotes.length}）</h3>
            {selected.linkedNotes.map((ln) => (
              <a
                key={ln.id}
                className="sgm-linked-note-card"
                href={knowledgeHref(ln.id, "read")}
                onClick={() => onNavigate(selected.id)}
              >
                <span className="sgm-tier-badge">{ln.roleLabel}</span>
                <strong>{ln.title}</strong>
                <small>打开私人笔记 →</small>
              </a>
            ))}
          </div>
        )}
        <h3>知识联系</h3>
        {relations.map((r) => {
          const outgoing = r.fromId === selected.id,
            id = outgoing ? r.toId : r.fromId,
            node = nodes.get(id)!;
          return (
            <div className="sgm-relation" key={r.id}>
              <small className={r.kind}>
                {r.kind === "contains" ? "包含" : relationLabels[r.kind]}{" "}
                {r.kind === "related" ? "↔" : outgoing ? "→" : "←"}
                {r.teachingSuggestion && " · 教学建议，待审核"}
              </small>
              <a href={graphNodeHref(node)} onClick={() => onNavigate(id)}>
                {node.title}
              </a>
              <p>{r.reason || "尚未补充关系理由。"}</p>
              {r.basis && (
                <details>
                  <summary>关系依据</summary>
                  <p>{r.basis}</p>
                </details>
              )}
              <button onClick={() => onLocate(id)}>在图中定位</button>
            </div>
          );
        })}
        {!relations.length && (
          <p>
            {selected.kind === "course"
              ? "课程结构"
              : selected.publicLesson
                ? "这篇讲解还没有已登记的知识关系。"
                : "还没有登记关系。可以在知识页补充联系与理由。"}
          </p>
        )}
      </div>
    </aside>
  );
}
