/**
 * Immutable graph of corporate entities and typed relationships.
 *
 * Absence is not denial: existence queries are TRI-STATE.
 * YES if an edge is present; NO only when completeness is declared;
 * otherwise UNKNOWN.
 *
 * Ported from: checker/entity_graph.py (placedon-law-backend)
 */

export const KIND_COMPANY = "COMPANY" as const;
export const KIND_INDIVIDUAL = "INDIVIDUAL" as const;
export type Kind = typeof KIND_COMPANY | typeof KIND_INDIVIDUAL;

export const REL_DIRECTOR_OF = "DIRECTOR_OF" as const;
export const REL_RELATIVE_OF = "RELATIVE_OF" as const;
export const REL_CONTROLS = "CONTROLS" as const;
export const REL_HOLDS_SHARES_IN = "HOLDS_SHARES_IN" as const;
export const REL_PARTNER_IN = "PARTNER_IN" as const;
export const REL_MEMBER_OF = "MEMBER_OF" as const;
export const REL_PROMOTER_OF = "PROMOTER_OF" as const;
export const REL_MANAGER_OF = "MANAGER_OF" as const;
export const REL_CEO_OF = "CEO_OF" as const;
export type Rel =
  | typeof REL_DIRECTOR_OF
  | typeof REL_RELATIVE_OF
  | typeof REL_CONTROLS
  | typeof REL_HOLDS_SHARES_IN
  | typeof REL_PARTNER_IN
  | typeof REL_MEMBER_OF
  | typeof REL_PROMOTER_OF
  | typeof REL_MANAGER_OF
  | typeof REL_CEO_OF;

export const ANSWER_YES = "YES" as const;
export const ANSWER_NO = "NO" as const;
export const ANSWER_UNKNOWN = "UNKNOWN" as const;
export type Answer = typeof ANSWER_YES | typeof ANSWER_NO | typeof ANSWER_UNKNOWN;

export interface Entity {
  readonly id: string;
  readonly kind: Kind;
}

export interface Relationship {
  readonly src: string;
  readonly rel: Rel;
  readonly dst: string;
  readonly asOf?: string | null;
  readonly percent?: number | null;
  readonly basis?: string;
}

const DIR_OUT = "OUT" as const;
const DIR_IN = "IN" as const;
type Direction = typeof DIR_OUT | typeof DIR_IN;

interface Complete {
  readonly entity: string;
  readonly rel: Rel;
  readonly direction: Direction;
}

function completeKey(c: Complete): string {
  return `${c.entity}|${c.rel}|${c.direction}`;
}

export class EntityGraph {
  readonly entities: readonly Entity[];
  readonly relationships: readonly Relationship[];
  private readonly _completeness: ReadonlySet<string>;
  private readonly _entityIds: ReadonlySet<string>;

  constructor(
    entities: readonly Entity[] = [],
    relationships: readonly Relationship[] = [],
    completeness: readonly Complete[] = [],
  ) {
    this.entities = entities;
    this.relationships = relationships;
    this._completeness = new Set(completeness.map(completeKey));
    this._entityIds = new Set(entities.map((e) => e.id));
  }

  private _with(
    entities: readonly Entity[],
    relationships: readonly Relationship[],
    completeness: readonly Complete[],
  ): EntityGraph {
    return new EntityGraph(entities, relationships, completeness);
  }

  private _completeList(): Complete[] {
    return [...this._completeness].map((k) => {
      const [entity, rel, direction] = k.split("|");
      return { entity, rel: rel as Rel, direction: direction as Direction };
    });
  }

  withEntity(entity: Entity): EntityGraph {
    if (!entity.id) throw new Error("an entity needs a non-empty id");
    if (this._entityIds.has(entity.id)) return this;
    return this._with([...this.entities, entity], this.relationships, this._completeList());
  }

  withRelationship(r: Relationship): EntityGraph {
    if (r.src === r.dst) throw new Error(`a relationship must be between two entities, not '${r.src}' to itself`);
    if (r.percent != null && (r.percent < 0 || r.percent > 100))
      throw new Error(`a shareholding percent must be in [0,100], got ${r.percent}`);
    const missing = [r.src, r.dst].filter((id) => !this._entityIds.has(id));
    if (missing.length) throw new Error(`add entities before relating them; unknown: ${missing.sort().join(", ")}`);
    return this._with(this.entities, [...this.relationships, r], this._completeList());
  }

  declareComplete(entity: string, rel: Rel): EntityGraph {
    const c: Complete = { entity, rel, direction: DIR_OUT };
    if (this._completeness.has(completeKey(c))) return this;
    return this._with(this.entities, this.relationships, [...this._completeList(), c]);
  }

  declareCompleteInto(entity: string, rel: Rel): EntityGraph {
    const c: Complete = { entity, rel, direction: DIR_IN };
    if (this._completeness.has(completeKey(c))) return this;
    return this._with(this.entities, this.relationships, [...this._completeList(), c]);
  }

  private _isComplete(entity: string, rel: Rel, direction: Direction): boolean {
    return this._completeness.has(completeKey({ entity, rel, direction }));
  }

  completeInto(entity: string, rel: Rel): boolean {
    return this._isComplete(entity, rel, DIR_IN);
  }

  out(src: string, rel: Rel): Relationship[] {
    return this.relationships.filter((r) => r.src === src && r.rel === rel);
  }

  into(dst: string, rel: Rel): Relationship[] {
    return this.relationships.filter((r) => r.dst === dst && r.rel === rel);
  }

  directorsOf(company: string): string[] {
    return this.into(company, REL_DIRECTOR_OF).map((r) => r.src);
  }

  controllersOf(company: string): string[] {
    return this.into(company, REL_CONTROLS).map((r) => r.src);
  }

  holds(src: string, rel: Rel, dst: string): Answer {
    if (this.relationships.some((r) => r.src === src && r.rel === rel && r.dst === dst))
      return ANSWER_YES;
    if (this._isComplete(src, rel, DIR_OUT) || this._isComplete(dst, rel, DIR_IN))
      return ANSWER_NO;
    return ANSWER_UNKNOWN;
  }

  isDirector(individual: string, company: string): Answer {
    return this.holds(individual, REL_DIRECTOR_OF, company);
  }

  areRelatives(a: string, b: string): Answer {
    if (this.relationships.some(
      (r) => r.rel === REL_RELATIVE_OF && ((r.src === a && r.dst === b) || (r.src === b && r.dst === a)),
    ))
      return ANSWER_YES;
    if (this._isComplete(a, REL_RELATIVE_OF, DIR_OUT) || this._isComplete(b, REL_RELATIVE_OF, DIR_OUT))
      return ANSWER_NO;
    return ANSWER_UNKNOWN;
  }

  shareholding(holder: string, company: string): number | null {
    for (const r of this.out(holder, REL_HOLDS_SHARES_IN)) {
      if (r.dst === company) return r.percent ?? null;
    }
    return null;
  }

  entityKind(entityId: string): Kind | null {
    const e = this.entities.find((x) => x.id === entityId);
    return e ? e.kind : null;
  }
}
