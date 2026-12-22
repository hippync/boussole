// One line of the eval report on why a model reply was not shown (#74): names and numbers only.
import type { TurnFacts } from "../../packages/harness/src/turn/index.ts";

export function reasonsOf(f: TurnFacts): string {
  return [
    ...f.rejected.map((checks, i) => `try ${i + 1} failed ${checks.join(", ")}`),
    ...f.judgeFailures.map(({ use, failure }) => `judge (${use}): ${failure}`),
    ...(f.notChecked ? [`attempt not checked: ${f.notChecked}`] : []),
    ...(f.notAsked ? [`model not asked: ${f.notAsked}`] : []),
    ...(f.replyFailed ? [`reply failed: ${f.replyFailed}`] : []),
    ...(f.budgetSpent ? ["time budget spent"] : []),
    ...(f.calls.length > 0
      ? [`calls: ${f.calls.map((c) => `${c.name} ${c.ms} ms ${c.end}`).join(", ")}`]
      : []),
  ].join("; ");
}
