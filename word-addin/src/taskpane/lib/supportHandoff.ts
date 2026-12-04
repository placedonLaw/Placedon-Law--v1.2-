/**
 * Getting a failure from the task pane to a human.
 *
 * "Contact support" used to be a `mailto:` ANCHOR, which desktop Word simply
 * refuses to follow: the user clicked it, nothing happened, and the request
 * id they needed only ever existed inside the draft that never opened.
 *
 * The hand-off opens Placedon's support page and copies diagnostics to the
 * clipboard. Either step can be refused by the host, so each is attempted
 * independently; when both fail the block is put on screen to copy by hand.
 */
import { SUPPORT_EMAIL, supportDetailLines, type UserFacingError } from "@mike/client";

export type SupportErrorFields = Pick<
  UserFacingError,
  "title" | "message" | "kind" | "status" | "code" | "requestId"
>;

export interface SupportContext {
  /** Where it happened: a screen name or the pane URL. */
  page?: string;
  /** Free text from the call site, e.g. which document. */
  note?: string;
  /** Which client. */
  product?: string;
  when?: Date;
  /** Injected in tests; defaults to `navigator.userAgent` when present. */
  userAgent?: string;
}

/** Both steps worked: the draft is open and the block is on the clipboard. */
export const SUPPORT_DRAFT_AND_CLIPBOARD_MESSAGE =
  "Support page opened — details are also on your clipboard";

/** The draft opened, but the clipboard was refused. */
export const SUPPORT_DRAFT_MESSAGE = "Support page opened";

/**
 * The block the user pastes into the support form. Pure and fully
 * parameterised so the exact text can be asserted.
 */
export function buildSupportDiagnostics(
  error: SupportErrorFields,
  context: SupportContext = {},
): string {
  const lines: string[] = [
    "Placedon support details",
    `What happened: ${error.title}`,
    `Message shown: ${error.message}`,
  ];
  if (context.note) lines.push(`Details: ${context.note}`);
  // The same lines the support email carries, from the one shared builder.
  lines.push(...supportDetailLines(error, context));
  return lines.join("\n");
}

export interface SupportHandoffResult {
  tone: "success" | "info";
  message: string;
  /**
   * Present only when neither the draft nor the clipboard worked: the block
   * goes on screen so the user can select and copy it by hand.
   */
  details?: string;
}

/**
 * What to tell the user after trying the clipboard and the mail draft.
 *
 * There is no dead end: even with both refused they are told the address and
 * shown exactly what to send. Nothing here is an error — the failure they
 * came from was already reported; this is the hand-off.
 */
export function supportHandoffResult(args: {
  copied: boolean;
  opened: boolean;
  /** The diagnostics, surfaced only on the both-refused path. */
  details: string;
}): SupportHandoffResult {
  if (args.opened) {
    return args.copied
      ? { tone: "success", message: SUPPORT_DRAFT_AND_CLIPBOARD_MESSAGE }
      : { tone: "success", message: SUPPORT_DRAFT_MESSAGE };
  }
  if (args.copied) {
    return {
      tone: "info",
      message: "Support details copied to clipboard",
    };
  }
  return {
    tone: "info",
    message: "Support details",
    details: args.details,
  };
}

export { SUPPORT_EMAIL };
