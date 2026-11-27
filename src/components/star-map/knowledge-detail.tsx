import {
  knowledgeHref,
  graphNodeHref,
  type CloudLens,
  type CloudNodeSignal,
  type KnowledgeGraph,
  type GraphNode,
} from "@/lib/star-map/model";
import { relationLabels } from "@/lib/knowledge/schema";

const STATUS_LABELS = {
  blocker: "待解卡点",
  active: "正在学习",
  noted: "已做笔记",
  idle: "待探索",
} as const;

function isSameTitle(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  const norm = (s: string) => s.replace(/[\s：:·\-—（）()]/g, "").toLowerCase();
  const na = norm(a);
  const nb = norm(b);
  return na === nb || na.includes(nb) || nb.includes(na);
}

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
  const status = cloudSignal?.status ?? "idle";
  const domain = graph.domains.find((d) => d.id === selected.domainId);
  const distinctKpTitle =
    cloudSignal?.reusableKpTitle &&
    !isSameTitle(cloudSignal.reusableKpTitle, selected.title)
      ? cloudSignal.reusableKpTitle
      : null;

  return (
    <aside
      className="sgm-detail"
      data-scene-ui
      aria-labelledby="sgm-detail-title"
    >
      <header>
        <span className="sgm-detail-domain">
          <i
            aria-hidden="true"
            style={{ background: domain?.color ?? "#38bdf8" }}
          />
          {domain?.title ?? "所在领域"}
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
        {selected.summary && (
          <p className="sgm-detail-summary">{selected.summary}</p>
        )}

        <div className="sgm-cloud-badges">
          <span className={`sgm-status-badge is-${status}`}>
            {STATUS_LABELS[status]}
          </span>
          {cloudSignal?.masteryBandLabel &&
            cloudSignal.masteryBand !== "unseen" && (
              <span
                className="sgm-tier-badge"
                data-mastery-band={cloudSignal.masteryBand}
              >
                {cloudSignal.masteryBandLabel}
              </span>
            )}
          <span className="sgm-tier-badge sgm-facts">
            {selected.kind === "course"
              ? `${selected.sourceCount} 份参考来源`
              : selected.publicLesson
                ? `版本 ${selected.publicLesson.version} · ${selected.sourceCount} 份来源`
                : selected.noteLength
                  ? `已留笔记 · ${selected.sourceCount} 份来源`
                  : `${selected.sourceCount} 份来源`}
          </span>
        </div>

        {/* 主行动按钮置顶于首屏黄金阅读位，先给出清晰入口 */}
        <div className="sgm-detail-actions">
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
          {selected.learning && (
            <a
              className="sgm-read is-secondary"
              href={`/learn/session/${selected.learning.recordId}`}
            >
              继续学习记录
            </a>
          )}
          {!selected.publicLesson && selected.kind !== "course" && (
            <a
              className="sgm-read is-secondary"
              href={knowledgeHref(selected.id, "connections")}
              onClick={() => onNavigate(selected.id)}
            >
              编辑来源与关系
            </a>
          )}
        </div>

        {cloudSignal &&
          (distinctKpTitle ||
            cloudSignal.primaryExternalMaterial ||
            cloudSignal.cognitiveInvariantTitle ||
            cloudSignal.causalSupportHint ||
            cloudSignal.structureReason ||
            cloudSignal.cognitiveReason) && (
            <div className="sgm-cloud-evidence" data-cloud-status={status}>
              {distinctKpTitle && (
                <p className="sgm-cloud-subreason">
                  <strong>核心知识点：</strong>
                  {distinctKpTitle}
                </p>
              )}
              {cloudSignal.cognitiveInvariantTitle && (
                <p className="sgm-cloud-subreason">
                  <strong>核心思维方法：</strong>
                  {cloudSignal.cognitiveInvariantTitle}
                </p>
              )}
              {cloudSignal.causalSupportHint && (
                <p className="sgm-cloud-subreason">
                  {cloudSignal.causalSupportHint}
                </p>
              )}
              <p className="sgm-cloud-reason">
                <strong>
                  {lens === "cognitive" ? "学习状态：" : "关联说明："}
                </strong>
                {lens === "cognitive"
                  ? cloudSignal.cognitiveReason
                  : cloudSignal.structureReason}
              </p>
              {lens === "structure" && status !== "idle" && (
                <p className="sgm-cloud-subreason">
                  个人进展：{cloudSignal.cognitiveReason}
                </p>
              )}
              {cloudSignal.primaryExternalMaterial && (
                <a
                  className="sgm-ext-ref-card"
                  href={cloudSignal.primaryExternalMaterial.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <small>推荐配合阅读的公开好课 ↗</small>
                  <strong>{cloudSignal.primaryExternalMaterial.title}</strong>
                  <span>{cloudSignal.primaryExternalMaterial.locator}</span>
                </a>
              )}
              {cloudSignal.crossCourseCount > 1 &&
                cloudSignal.sharedLessons.length > 1 && (
                  <div className="sgm-shared-lessons">
                    <small>
                      以下 {cloudSignal.crossCourseCount} 处课程单元也会用到：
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
              <button type="button" onClick={() => onLocate(id)}>
                在图中定位
              </button>
            </div>
          );
        })}
        {!relations.length && (
          <p className="sgm-empty-rel">
            {selected.kind === "course"
              ? "展开下方单元即可查看具体章节联系。"
              : selected.publicLesson
                ? "这篇讲解还没有已登记的知识关系。"
                : "还没有登记关系，可在知识页补充联系与理由。"}
          </p>
        )}
      </div>
    </aside>
  );
}
