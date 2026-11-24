// Fixed teaching calculation only. No user code, network, authentication or database.
export function calculate(grossBps, tradedMultiple, feeBps, slippageBps) {
  const values = [grossBps, tradedMultiple, feeBps, slippageBps];
  if (!values.every(Number.isFinite) || tradedMultiple < 0 || feeBps < 0 || slippageBps < 0)
    throw new Error("参数必须是有效数字，成交额与成本不得为负。");
  const costBps = tradedMultiple * (feeBps + slippageBps);
  return { costBps, netBps: grossBps - costBps };
}

export function crossing(a, b) {
  const denominator = a.tradedMultiple - b.tradedMultiple;
  if (denominator === 0) return { kind: a.grossBps === b.grossBps ? "all" : "none", costBps: null };
  const costBps = (a.grossBps - b.grossBps) / denominator;
  return { kind: costBps < 0 ? "outside-nonnegative-range" : "finite", costBps };
}

export function availability(row) {
  if (!row.available_at || !row.ingested_at) return "unknown";
  const timestamps = [row.available_at, row.ingested_at, row.decision_at].map(Date.parse);
  if (!timestamps.every(Number.isFinite)) throw new Error("无法解析时间。");
  return timestamps[0] <= timestamps[2] && timestamps[1] <= timestamps[2] ? "available" : "unavailable";
}
