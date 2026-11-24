import {
  proposalSchema,
  editableFields,
  type Proposal,
  type EditableField,
} from "./proposal";
import type { CheckPackage } from "./package";
import type { Comparison, Fragment } from "./evidence";
const { pack, comparisons, evidenceHashes } = JSON.parse(
  document.getElementById("data")!.textContent!,
) as {
  pack: CheckPackage;
  comparisons: Comparison[];
  evidenceHashes: string[];
};
const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const escape = (x: unknown) =>
  String(x).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const labels: Record<EditableField, string> = {
  title: "材料标题",
  sourceVersion: "来源版本说明",
  language: "语言",
  access: "访问条件",
  summary: "这份材料解决什么",
  startingPoint: "建议从哪里开始",
  prerequisites: "已有基础",
  practice: "学习后尝试",
  limits: "适用限制",
};
const states = {
  initial: "首次核验",
  unchanged: "采集文本一致",
  changed: "观察到差异",
  unverified: "本次未核验",
};
let selected = 0,
  filter = "all",
  saved: Proposal["changes"] = [],
  dirty = false;
const edits = new Map<
  number,
  { values: Record<EditableField, string>; note: string; reviewed: boolean }
>();
const notify = (s: string) => {
  $("notice").textContent = s;
};
function visible() {
  return pack.catalog.materials
    .map((m, i) => ({ m, i }))
    .filter(({ i }) => filter === "all" || comparisons[i].state === filter);
}
function navigation() {
  const rows = visible();
  $("materials").innerHTML =
    rows
      .map(
        ({ m, i }) =>
          `<button data-index="${i}" ${i === selected ? 'aria-current="true"' : ""}><span>${escape(m.title)}</span><small>${states[comparisons[i].state]}${saved.some((s) => s.id === m.id) ? " · 有修订草案" : ""}</small></button>`,
      )
      .join("") || "<p>本批没有符合条件的材料。</p>";
  $("picker").innerHTML = rows
    .map(
      ({ m, i }) =>
        `<option value="${i}" ${i === selected ? "selected" : ""}>${escape(m.title)}</option>`,
    )
    .join("");
  $("materials")
    .querySelectorAll<HTMLButtonElement>("button")
    .forEach((b) => (b.onclick = () => choose(Number(b.dataset.index))));
  $("download").textContent =
    `下载修订草案${saved.length ? `（${saved.length}）` : ""}`;
}
function choose(i: number) {
  selected = i;
  navigation();
  render();
  $("detail").focus({ preventScroll: true });
}
function excerpts(list: Fragment[], empty: string) {
  const samples = list.filter((f) => f.excerpt);
  const ul = (fragments: Fragment[]) =>
    `<ul class="excerpts">${fragments.map((f) => `<li>${escape(f.excerpt)}${f.characters > f.excerpt.length ? "…" : ""}</li>`).join("")}</ul>`;
  return samples.length
    ? ul(samples.slice(0, 3)) +
        (samples.length > 3
          ? `<details class="more-excerpts"><summary>展开其余 ${samples.length - 3} 条短摘录</summary>${ul(samples.slice(3))}</details>`
          : "")
    : `<p class="muted">${empty}</p>`;
}
function render() {
  if (!visible().length) {
    $("detail").innerHTML =
      '<div class="empty"><h2>本批没有这类结果</h2><p>可切换筛选，继续查看其他材料。</p></div>';
    return;
  }
  const m = pack.catalog.materials[selected],
    o = pack.observations[selected],
    c = comparisons[selected];
  if (!edits.has(selected))
    edits.set(selected, {
      values: Object.fromEntries(
        editableFields.map((f) => [f, m[f]]),
      ) as Record<EditableField, string>,
      note: "",
      reviewed: false,
    });
  const edit = edits.get(selected)!;
  const explanation =
    c.state === "initial"
      ? "这是该地址首次取得可比较文本，只建立基线，不能据此声称内容更新。"
      : c.state === "unchanged"
        ? "本次提取的文本摘要与前次一致；未检查脚本加载内容、视频或链接里的章节。"
        : c.state === "changed"
          ? "提取的页面文本发生变化。请核对是否涉及学习内容、导航或页面排版，再决定是否修改材料卡。"
          : "本次未取得足够的可比较文本。现有材料仍保留；工具不会判断材料失效，也不会替它刷新核验日期。";
  $("detail").innerHTML =
    `<div class="material-heading"><div><p class="domain">${escape(m.domain)}</p><h2>${escape(m.title)}</h2><p>${escape(m.publisher)}</p></div><a class="source-link" href="${escape(m.url)}" target="_blank" rel="noopener noreferrer">核对原来源 ↗</a></div><section class="finding ${c.state}"><h3>${states[c.state]}</h3><p>${explanation}</p><dl><div><dt>检查时间</dt><dd>${escape(new Date(o.current.checkedAt).toLocaleString("zh-CN"))}</dd></div><div><dt>获取结果</dt><dd>${escape(o.current.code)}${o.current.http ? ` / HTTP ${o.current.http}` : ""}</dd></div><div><dt>比较基线</dt><dd>${c.priorAt ? escape(new Date(c.priorAt).toLocaleString("zh-CN")) : "暂无可比较基线"}</dd></div></dl></section>
 <section class="evidence"><h3>${c.state === "changed" ? "这次观察到了什么" : "本次取得的短摘录"}</h3>${c.state === "changed" ? `<div class="comparison"><div><h4>前次减少 · ${c.removed.length} 段</h4>${excerpts(c.removed, "变化段落没有保留短摘录，只有摘要；不能逐字重放旧文。")}</div><div><h4>本次增加 · ${c.added.length} 段</h4>${excerpts(c.added, "变化段落没有保留短摘录。请打开原来源核对。")}</div></div>` : excerpts(o.current.fragments, "没有可展示的文本摘录。可以打开原来源人工查看，当前工具不支持把失败结果改为已核验。")}
 <p class="muted">摘录是有限样本，合计最多 1,000 字符，不代表页面全文、视频或完整课程。${c.metadataChanged ? "页面标题或服务器元数据也有变化。" : ""}${c.state === "changed" && !c.added.length && !c.removed.length ? "段落摘要相同但顺序不同。" : ""}</p><details><summary>查看采集位置与范围</summary><dl class="technical"><dt>原地址</dt><dd>${escape(m.url)}</dd><dt>实际地址</dt><dd>${escape(o.current.finalUrl)}</dd><dt>页面标题</dt><dd>${escape(o.current.title || "未取得")}</dd><dt>取得范围</dt><dd>${o.current.characters} 字符，${o.current.fragments.length} 段摘要；不执行网页脚本</dd><dt>提取器</dt><dd>${escape(o.current.parser)}</dd></dl></details></section>
 <section class="editor"><details id="editor" ${saved.some((s) => s.id === m.id) ? "open" : ""}><summary>核对并编辑材料卡<span>${saved.some((s) => s.id === m.id) ? "已加入草案" : "尚未修改"}</span></summary><p class="muted">只修改已有导读字段。原地址、领域、机构与审核层级保持不变；没有实质修订时保留本次检查记录即可。</p><form id="edit-form"><div class="fields">${editableFields.map((f) => `<div class="field"><label for="edit-${f}">${labels[f]}</label><textarea id="edit-${f}" data-field="${f}" rows="${["title", "language"].includes(f) ? 1 : 3}" maxlength="1000" required>${escape(edit.values[f])}</textarea></div>`).join("")}</div><label for="note">本次核对依据与修改原因</label><textarea id="note" rows="3" minlength="8" maxlength="1000" required placeholder="说明原来源中的依据，以及这处修改对学习者的影响">${escape(edit.note)}</textarea><label class="check"><input id="reviewed" type="checkbox" ${edit.reviewed ? "checked" : ""} required>我已核对原来源与本次修改；这不代表领域专家审核。</label><div class="form-actions"><button class="primary" type="submit" ${o.current.state !== "readable" ? "disabled" : ""}>加入修订草案</button><button type="button" id="remove">撤下这张卡的草案</button></div>${o.current.state !== "readable" ? '<p class="warning">本次未核验，不能加入待发布修订。可打开原来源人工查看，之后重新运行检查。</p>' : ""}</form></details></section>`;
  const form = $("edit-form") as HTMLFormElement;
  form.querySelectorAll<HTMLTextAreaElement>("[data-field]").forEach(
    (t) =>
      (t.oninput = () => {
        edit.values[t.dataset.field as EditableField] = t.value;
        dirty = true;
      }),
  );
  $("note").oninput = () => {
    edit.note = $<HTMLTextAreaElement | HTMLSelectElement>("note").value;
    dirty = true;
  };
  $("reviewed").onchange = () => {
    edit.reviewed = $<HTMLInputElement>("reviewed").checked;
    dirty = true;
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    const patch = Object.fromEntries(
      editableFields
        .filter((f) => edit.values[f].trim() !== m[f])
        .map((f) => [f, edit.values[f].trim()]),
    );
    if (!Object.keys(patch).length) {
      notify("没有实质字段变化。本次核验已保存在检查包中，无需发布。");
      return;
    }
    if (o.current.state !== "readable") {
      notify("本次未核验，不能加入待发布修订。");
      return;
    }
    const candidate = {
      id: m.id,
      evidenceHash: evidenceHashes[selected],
      reviewed: edit.reviewed,
      note: edit.note,
      patch,
    };
    const parsed = proposalSchema.safeParse({
      format: 1,
      packageId: pack.id,
      packageHash: pack.checksum,
      changes: [candidate],
    });
    if (!parsed.success) {
      notify("请填写完整字段、至少 8 个字的依据，并确认已核对原来源。");
      return;
    }
    saved = [...saved.filter((s) => s.id !== m.id), parsed.data.changes[0]];
    dirty = true;
    navigation();
    notify(`已加入「${m.title}」的修订草案。尚未下载或发布。`);
  };
  $("remove").onclick = () => {
    saved = saved.filter((s) => s.id !== m.id);
    edits.delete(selected);
    dirty = true;
    navigation();
    render();
    notify("已撤下这张卡的草案，当前公开材料没有变化。");
  };
}
$("filter").onchange = () => {
  filter = $<HTMLTextAreaElement | HTMLSelectElement>("filter").value;
  selected = visible()[0]?.i ?? 0;
  navigation();
  render();
};
$("picker").onchange = () =>
  choose(Number($<HTMLTextAreaElement | HTMLSelectElement>("picker").value));
$("batch").textContent =
  `${new Date(pack.createdAt).toLocaleString("zh-CN")} 检查的 12 个来源`;
$("download").onclick = () => {
  if (!saved.length) {
    notify("还没有已加入的修订。可以展开当前材料的编辑区，核对后加入草案。");
    return;
  }
  const result = proposalSchema.parse({
    format: 1,
    packageId: pack.id,
    packageHash: pack.checksum,
    changes: saved,
  });
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(result, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${pack.id}-修订草案.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  dirty = [...edits.entries()].some(([i, edit]) => {
    const m = pack.catalog.materials[i],
      s = saved.find((c) => c.id === m.id);
    return (
      editableFields.some(
        (f) => edit.values[f].trim() !== (s?.patch[f] ?? m[f]),
      ) ||
      edit.note !== (s?.note ?? "") ||
      edit.reviewed !== (s?.reviewed ?? false)
    );
  });
  notify(
    `已下载 ${saved.length} 张卡的修订草案，尚未发布。双击项目中的“发布公开材料修订.command”，选择本审核包与草案，核对具体差异后确认。未加入草案的编辑不会导出。`,
  );
};
$("import").onchange = async () => {
  try {
    const file = $<HTMLInputElement>("import").files?.[0];
    if (!file) return;
    if (file.size > 65536) throw Error("文件过大");
    const p = proposalSchema.parse(JSON.parse(await file.text()));
    if (p.packageId !== pack.id || p.packageHash !== pack.checksum)
      throw Error("草案不属于本审核包，请打开匹配的检查包");
    const ids = new Set<string>();
    for (const c of p.changes) {
      const i = pack.catalog.materials.findIndex((m) => m.id === c.id);
      if (
        i < 0 ||
        ids.has(c.id) ||
        c.evidenceHash !== evidenceHashes[i] ||
        pack.observations[i].current.state !== "readable"
      )
        throw Error("草案依据不匹配");
      ids.add(c.id);
    }
    if (
      (dirty || saved.length) &&
      !window.confirm(
        "打开文件会替换本窗口的草案。未下载的编辑会丢失，是否继续？",
      )
    )
      return;
    edits.clear();
    saved = p.changes;
    for (const c of saved) {
      const i = pack.catalog.materials.findIndex((m) => m.id === c.id),
        m = pack.catalog.materials[i];
      edits.set(i, {
        values: {
          ...Object.fromEntries(editableFields.map((f) => [f, m[f]])),
          ...c.patch,
        } as Record<EditableField, string>,
        note: c.note,
        reviewed: c.reviewed,
      });
    }
    dirty = false;
    filter = "all";
    $<HTMLTextAreaElement | HTMLSelectElement>("filter").value = "all";
    selected = pack.catalog.materials.findIndex((m) => m.id === saved[0].id);
    navigation();
    render();
    notify(`已打开 ${saved.length} 张卡的草案，内容可继续编辑；尚未发布。`);
  } catch (e) {
    notify(
      e instanceof Error && e.message.includes("审核包")
        ? e.message
        : "无法打开草案：格式、字段或采集依据不匹配。当前编辑保持不变。",
    );
  } finally {
    $<HTMLInputElement>("import").value = "";
  }
};
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
});
navigation();
render();
