import { z } from "zod";

/** pg-boss queue names and payloads. The worker creates the queues; web only sends. */
export const QUEUES = {
  profileBuild: "profile.build",
} as const;

export const profileBuildJobSchema = z.object({
  userId: z.string(),
  cvVersionId: z.string(),
  linkedinVersionId: z.string().nullable(),
  /** Set when revising: the draft the answers/corrections apply to. */
  baseVersionId: z.string().nullable(),
  answers: z.array(z.object({ question: z.string(), answer: z.string() })),
  corrections: z.array(z.object({ section: z.string(), text: z.string() })),
});
export type ProfileBuildJob = z.infer<typeof profileBuildJobSchema>;

/** Opus profile builds are slow and costly: one retry, 15-minute expiry. */
export const PROFILE_BUILD_SEND_OPTIONS = { retryLimit: 1, retryDelay: 30, expireInSeconds: 900 };
