// The ProfileDraft schema lives in @jobpilot/core because the profile store and
// the evaluator also read it; this file is the agent's view of its own output.
export {
  profileDraftSchema,
  profileQuestionSchema,
  type ProfileDraft,
  type ProfileQuestion,
} from "@jobpilot/core";
