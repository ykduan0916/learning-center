import {
  blankFeedback,
  parseFeedback,
  feedbackSchema,
  roles,
  statuses,
  type Feedback,
  type ReviewRef,
} from "./schema";

type Payload = {
  id: string;
  appBuild: string;
  units: Array<{ ref: ReviewRef; title: string }>;
};
const packet = JSON.parse(
  document.getElementById("packet-data")!.textContent!,
) as Payload;
const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const form = $<HTMLFormElement>("feedback-form");
const input = (id: string) =>
  $<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(id);
const records = new Map(
  packet.units.map((unit) => [
    unit.ref.unitId,
    blankFeedback(
      unit.ref,
      packet.appBuild,
      crypto.randomUUID(),
      new Date().toISOString(),
    ),
  ]),
);
const dirty = new Set<string>();
let selected = packet.units[0].ref.unitId;
const current = () => records.get(selected)!;
const error = (message: string) => {
  $("error").textContent = message;
  $("error").hidden = !message;
};
const notice = (message: string) => {
  $("status").textContent = message;
};
const updateExposure = () => {
  $("exposure").textContent = current().context.openedReviewMaterial
    ? "已在本表打开含参考的审核材料；此记录不会变成独立作答证明。"
    : "尚未在本表打开含参考的审核材料。";
};
function capture() {
  const r = current();
  r.reporter.alias = input("alias").value;
  r.reporter.background = input("background").value;
  r.reporter.role = input("role").value as Feedback["reporter"]["role"];
  r.context.step = input("step").value as Feedback["context"]["step"];
  for (const key of [
    "location",
    "goal",
    "assistanceNote",
    "evidenceNote",
  ] as const)
    r.context[key] = input(key).value;
  r.context.assistance = input("assistance")
    .value as Feedback["context"]["assistance"];
  r.context.priorExposure = input("priorExposure")
    .value as Feedback["context"]["priorExposure"];
  r.finding.category = input("category")
    .value as Feedback["finding"]["category"];
  r.finding.impact = input("impact").value as Feedback["finding"]["impact"];
  for (const key of ["expected", "actual", "takeaway", "nextStep"] as const)
    r.finding[key] = input(key).value;
}
function render() {
  const r = current();
  history.replaceState(null, "", `#${selected}`);
  for (const key of ["alias", "role", "background"] as const)
    input(key).value = r.reporter[key];
  for (const key of [
    "step",
    "location",
    "goal",
    "priorExposure",
    "assistance",
    "assistanceNote",
    "evidenceNote",
  ] as const)
    input(key).value = r.context[key];
  for (const key of [
    "category",
    "expected",
    "actual",
    "impact",
    "takeaway",
    "nextStep",
  ] as const)
    input(key).value = r.finding[key];
  $("selected-title").textContent = packet.units.find(
    (u) => u.ref.unitId === selected,
  )!.title;
  document
    .querySelectorAll<HTMLButtonElement>("[data-unit]")
    .forEach((button) => {
      if (button.dataset.unit === selected)
        button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    });
  document
    .querySelectorAll<HTMLElement>("[data-material]")
    .forEach((section) => {
      section.hidden = section.dataset.material !== selected;
    });
  updateExposure();
  const details =
    r.handling.status !== "unverified" || r.evidenceKind === "synthetic-test";
  $("import-meta").hidden = !details;
  $("import-meta").textContent =
    `${r.evidenceKind === "synthetic-test" ? "合成测试记录，不计入真人试学。" : ""}处理状态：${statuses[r.handling.status]}；${r.handling.owner ? `处理人：${r.handling.owner}。` : "尚未安排处理人。"}本表不会改写问题处理记录。`;
}
form.addEventListener("submit", (event) => event.preventDefault());
form.addEventListener("input", () => {
  capture();
  current().updatedAt = new Date().toISOString();
  dirty.add(selected);
  notice("当前页有未下载修改。关闭前请下载反馈或草稿。");
  error("");
  form.querySelectorAll("[aria-invalid]").forEach((field) => {
    field.removeAttribute("aria-invalid");
    field.removeAttribute("aria-describedby");
  });
});
document.querySelectorAll<HTMLButtonElement>("[data-unit]").forEach((button) =>
  button.addEventListener("click", () => {
    capture();
    selected = button.dataset.unit as ReviewRef["unitId"];
    if (
      $<HTMLDetailsElement>("review-materials").open &&
      !current().context.openedReviewMaterial
    ) {
      current().context.openedReviewMaterial = true;
      current().updatedAt = new Date().toISOString();
      dirty.add(selected);
    }
    render();
    error("");
    notice(
      dirty.has(selected)
        ? "已回到这份页内草稿，仍需主动下载。"
        : "只在当前页面暂存；下载文件后可再次打开。",
    );
  }),
);
$("review-materials").addEventListener("toggle", () => {
  if (
    $<HTMLDetailsElement>("review-materials").open &&
    !current().context.openedReviewMaterial
  ) {
    current().context.openedReviewMaterial = true;
    current().updatedAt = new Date().toISOString();
    dirty.add(selected);
    updateExposure();
    notice("本表已记下参考材料接触情况。关闭前请下载更新后的记录。");
  }
});
function download(readiness: Feedback["readiness"]) {
  capture();
  error("");
  try {
    const record = feedbackSchema.parse({
      ...current(),
      readiness,
      updatedAt:
        current().readiness === readiness
          ? current().updatedAt
          : new Date().toISOString(),
    });
    const text = JSON.stringify(record, null, 2);
    const url = URL.createObjectURL(
      new Blob([text], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `feedback-${selected}-${record.id}-${Date.now()}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    records.set(selected, record);
    dirty.delete(selected);
    notice(
      `已发起${readiness === "draft" ? "草稿" : "完整反馈"}下载，请确认文件已保留。没有发送或写入账号。${dirty.size ? "另一个单元仍有未下载修改。" : ""}`,
    );
  } catch (err) {
    const parsed = feedbackSchema.safeParse({ ...current(), readiness });
    error(
      parsed.success
        ? "下载未完成，当前草稿仍保留。"
        : parsed.error.issues.map((issue) => issue.message).join("\n"),
    );
    const missing =
      readiness === "ready"
        ? ["alias", "location", "expected", "actual"].find(
            (id) => !input(id).value.trim(),
          )
        : undefined;
    if (missing) {
      input(missing).setAttribute("aria-invalid", "true");
      input(missing).setAttribute("aria-describedby", "error");
      input(missing).focus();
    }
    if (!missing) $("error").scrollIntoView({ block: "nearest" });
  }
}
$("download-ready").addEventListener("click", () => download("ready"));
$("download-draft").addEventListener("click", () => download("draft"));
$("import-button").addEventListener("click", () =>
  $<HTMLInputElement>("import-file").click(),
);
$("import-file").addEventListener("change", async () => {
  const field = $<HTMLInputElement>("import-file"),
    file = field.files?.[0];
  field.value = "";
  if (!file) return;
  error("");
  const button = $<HTMLButtonElement>("import-button");
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  notice("正在读取所选文件…当前草稿保留。");
  try {
    if (file.size > 512 * 1024)
      throw Error("反馈文件超过512KB，未读取，当前草稿保留。");
    const record = parseFeedback(
      JSON.parse(await file.text()),
      packet.units.map((u) => u.ref),
    );
    if (
      record.handling.status !== "unverified" ||
      record.handling.owner ||
      record.handling.revision ||
      record.handling.retest
    )
      throw Error(
        "这条反馈已有处理记录。请使用核验命令复查原文件，不在草稿表中改写已处理的问题；当前草稿保留。",
      );
    // Check before touching either draft; an invalid or cancelled import is read-only.
    capture();
    if (
      dirty.has(record.ref.unitId) &&
      !confirm(
        "这个单元有未下载修改。要用所选文件替换页内草稿吗？取消后可先下载。",
      )
    ) {
      notice("已取消导入，未下载的草稿仍保留。");
      return;
    }
    const alreadyOpened =
      records.get(record.ref.unitId)!.context.openedReviewMaterial ||
      $<HTMLDetailsElement>("review-materials").open;
    if (alreadyOpened && !record.context.openedReviewMaterial) {
      record.context.openedReviewMaterial = true;
      record.updatedAt = new Date().toISOString();
    }
    records.set(record.ref.unitId, record);
    selected = record.ref.unitId;
    if (alreadyOpened) dirty.add(selected);
    else dirty.delete(selected);
    render();
    notice(
      `已在本页打开${roles[record.reporter.role]}的${record.readiness === "draft" ? "草稿" : "反馈"}。原文件保持不变${alreadyOpened ? "；参考接触情况已有更新，需再次下载" : ""}。`,
    );
  } catch (err) {
    error(
      err instanceof Error && !err.message.startsWith("[")
        ? err.message
        : "文件格式或字段不正确，当前草稿保留。请使用本工具下载的反馈文件。",
    );
    notice("文件未导入，当前草稿保留。");
  } finally {
    button.disabled = false;
    button.setAttribute("aria-busy", "false");
  }
});
window.addEventListener("beforeunload", (event) => {
  if (dirty.size) {
    event.preventDefault();
    event.returnValue = "";
  }
});
form
  .querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
    "input,select,textarea",
  )
  .forEach((field) => {
    field.name = field.id;
    field.autocomplete = "off";
  });
$("import-button").setAttribute("aria-busy", "false");
if (packet.units.some((u) => `#${u.ref.unitId}` === location.hash))
  selected = location.hash.slice(1) as ReviewRef["unitId"];
render();
