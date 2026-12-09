/**
 * Consequence-based model routing for the compliance engine.
 *
 * HIGH-consequence tasks (legal determinations that drive corporate action)
 * refuse rather than degrade to a cheaper model.
 */

export const HIGH = "HIGH" as const;
export const MEDIUM = "MEDIUM" as const;
export const LOW = "LOW" as const;
export type Consequence = typeof HIGH | typeof MEDIUM | typeof LOW;

const TASK_CONSEQUENCE: Record<string, Consequence> = {
  "s180-borrowing-limit": HIGH,
  "s184-director-interest": HIGH,
  "s185-loans-to-directors": HIGH,
  "s186-investment-ceiling": HIGH,
  "s188-related-party": HIGH,
  "compliance-matrix": MEDIUM,
  "obligation-explain": MEDIUM,
  "company-profile-intake": LOW,
  "evidence-collection": LOW,
  "gazette-ocr": MEDIUM,
};

export function consequenceOf(task: string): Consequence {
  return TASK_CONSEQUENCE[task] ?? MEDIUM;
}

export class RefusedDegradation extends Error {
  readonly task: string;
  readonly consequence: Consequence;
  constructor(task: string, consequence: Consequence) {
    super(
      `${task} is ${consequence}-consequence and cannot run on a degraded model; ` +
        `provide a capable model or do not attempt this task`,
    );
    this.name = "RefusedDegradation";
    this.task = task;
    this.consequence = consequence;
  }
}

/**
 * Gate: throws RefusedDegradation if the task is HIGH-consequence and the
 * model is not in the capable set. Call before dispatching an LLM-assisted
 * compliance task.
 *
 * `isCapable` is injected so this module has no dependency on Mike's LLM
 * provider catalog — the caller (chat engine / assistant route) resolves it.
 */
export function assertCapable(
  task: string,
  isCapable: boolean,
): void {
  const c = consequenceOf(task);
  if (c === HIGH && !isCapable) {
    throw new RefusedDegradation(task, c);
  }
}
