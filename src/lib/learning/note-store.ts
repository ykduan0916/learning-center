import { ProfileError } from "../errors";
import { mutateKnowledge, readNode, readDomains } from "../knowledge/store";
import { readLearningSession } from "./store";
import { learningNoteRequestSchema } from "./note-schema";
import { buildLearningNote } from "./note-content";
import type { NodeData } from "../knowledge/schema";
type NoteResult =
  { mode: "preview"; node: NodeData } | { mode: "create"; id: string };
export async function learningNote(
  userId: string,
  sessionId: string,
  input: unknown,
  baseURL: string,
): Promise<NoteResult> {
  const p = learningNoteRequestSchema.safeParse(input);
  if (!p.success)
    throw new ProfileError(
      400,
      "INVALID_INPUT",
      p.error.issues[0]?.message || "笔记选择无效。",
    );
  const { command: c, mode } = p.data;
  const d = await readLearningSession(userId, sessionId);
  const node = buildLearningNote(d, c, baseURL);
  if (mode === "preview") {
    if (!(await readDomains(userId)).some((domain) => domain.id === c.domainId))
      throw new ProfileError(
        404,
        "DOMAIN_NOT_FOUND",
        "所选领域不存在，请重新选择自己的领域。",
      );
    return { mode, node };
  }
  const result = await mutateKnowledge(userId, {
    requestId: c.requestId,
    operation: { type: "node.create", data: node },
  });
  // A successful old request must never resurrect or claim a now-deleted note.
  try {
    await readNode(userId, result.id!);
  } catch (e) {
    if (e instanceof ProfileError && e.status === 404)
      throw new ProfileError(
        410,
        "NOTE_DELETED",
        "这次请求创建过的笔记已被删除，重试不会恢复它。需要新笔记时请重新选择并预览。",
      );
    throw e;
  }
  return { mode, id: result.id! };
}
