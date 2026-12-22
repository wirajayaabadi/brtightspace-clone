import type { OpportunityView } from "@/modules/pipeline/index";
import type { RequestContext, SessionActor } from "@/modules/platform/index";
import type { Translate } from "@/shared/i18n/translate";

/** What hangs on an opportunity besides its own facts: proposals, shared feasibility results, conversations, assessments. */
export async function OpportunityLinks(_props: { actor: SessionActor; view: OpportunityView; t: Translate; ctx: RequestContext }) {
  return null;
}
