/**
 * Per-call INR cost gating.
 *
 * In-memory budget tracker — each tenant/session gets a Budget, records
 * spend per call, and the gate refuses calls that would exceed the cap.
 *
 * All amounts are integer paise (1 INR = 100 paise) to avoid float drift.
 */

export class BudgetExhausted extends Error {
  readonly spentPaise: number;
  readonly capPaise: number;
  readonly callCostPaise: number;
  constructor(spentPaise: number, capPaise: number, callCostPaise: number) {
    const spent = (spentPaise / 100).toFixed(2);
    const cap = (capPaise / 100).toFixed(2);
    const cost = (callCostPaise / 100).toFixed(2);
    super(
      `budget exhausted: spent ₹${spent} of ₹${cap}, next call costs ₹${cost}`,
    );
    this.name = "BudgetExhausted";
    this.spentPaise = spentPaise;
    this.capPaise = capPaise;
    this.callCostPaise = callCostPaise;
  }
}

export interface BudgetEntry {
  readonly task: string;
  readonly costPaise: number;
  readonly at: number;
}

export class Budget {
  readonly capPaise: number;
  private _spentPaise = 0;
  private readonly _log: BudgetEntry[] = [];

  constructor(capInr: number) {
    this.capPaise = Math.round(capInr * 100);
  }

  get spentPaise(): number { return this._spentPaise; }
  get remainingPaise(): number { return Math.max(0, this.capPaise - this._spentPaise); }
  get spentInr(): number { return this._spentPaise / 100; }
  get remainingInr(): number { return this.remainingPaise / 100; }
  get log(): readonly BudgetEntry[] { return this._log; }

  /** Throws BudgetExhausted if the call would exceed the cap. */
  gate(task: string, costPaise: number): void {
    if (this._spentPaise + costPaise > this.capPaise) {
      throw new BudgetExhausted(this._spentPaise, this.capPaise, costPaise);
    }
  }

  /** Record a completed call's cost. */
  record(task: string, costPaise: number): void {
    this._spentPaise += costPaise;
    this._log.push({ task, costPaise, at: Date.now() });
  }

  /** Gate then record — the common path. Throws if would exceed. */
  charge(task: string, costPaise: number): void {
    this.gate(task, costPaise);
    this.record(task, costPaise);
  }
}

// ponytail: known per-call costs in paise, update when pricing changes
export const COST_PAISE: Record<string, number> = {
  "azure-di-read-page": 13,         // ~$0.0015/page × ₹85/$
  "azure-di-layout-page": 85,       // ~$0.01/page × ₹85/$
  "mistral-ocr-page": 34,           // ~$0.004/page × ₹85/$
  "llm-high-1k-tokens": 170,        // high-consequence model, ~$0.02/1k × ₹85/$
  "llm-medium-1k-tokens": 25,       // medium model, ~$0.003/1k × ₹85/$
  "llm-low-1k-tokens": 4,           // haiku-class, ~$0.0005/1k × ₹85/$
};
