import { z } from "zod";

/** Transcription of job-posting screenshots. */
export const transcriptionSchema = z.object({
  readable: z.boolean(),
  title: z.string().nullable(),
  company: z.string().nullable(),
  location: z.string().nullable(),
  text: z.string().describe("The full posting text, in reading order"),
  notes: z.string().nullable().describe("Anything cut off or unreadable"),
});
export type Transcription = z.infer<typeof transcriptionSchema>;
