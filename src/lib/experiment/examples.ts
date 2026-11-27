import type { CodeDraft } from "./schema";
import { getUnitExperimentSpec } from "./datasets";

export const codeExamples: Record<CodeDraft["language"], string> = {
  sql: `SELECT strategy, gross_pnl_bps,
       traded_notional_multiple,
       gross_pnl_bps - traded_notional_multiple * 6 AS net_bps
FROM strategies
WHERE "window" = 'training'
ORDER BY strategy;`,
  python: `import csv
from decimal import Decimal

cost_bps = Decimal("6")
with open("/strategies.csv") as source:
    for row in csv.DictReader(source):
        if row["window"] == "training":
            gross = Decimal(row["gross_pnl_bps"])
            turnover = Decimal(row["traded_notional_multiple"])
            net = gross - turnover * cost_bps
            print(row["strategy"], "净盈亏(bps):", net)
`,
};

export function codeExamplesForUnit(
  unitId?: string,
): Record<CodeDraft["language"], string> {
  const spec = unitId ? getUnitExperimentSpec(unitId) : null;
  return spec ? spec.examples : codeExamples;
}

export const initialCodeDraft = (unitId?: string): CodeDraft => ({
  language: "sql",
  ...codeExamplesForUnit(unitId),
});
