/**
 * pnpm eval: evaluator agreement on labelled JDs (BRD §9 M1: ≥ 8/10;
 * v1: ≥ 16/20). Fixtures from evals/fixtures/*.json plus every role you've
 * labelled in the app. Uses the active profile; costs real API money.
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { parseJob } from "@jobpilot/agents/parser";
import { evaluateJob } from "@jobpilot/agents/evaluator";
import {
  getActiveProfile,
  loadSettings,
  profileItemIds,
  renderProfileMarkdown,
  scoreEvaluation,
  VERDICTS,
  type Verdict,
} from "@jobpilot/core";
import { createDb, ensureUser, evaluations, jobs, overrides } from "@jobpilot/db";
import { desc, eq } from "drizzle-orm";

const fixtureSchema = z.object({
  id: z.string(),
  my_verdict: z.enum(VERDICTS),
  why: z.string().optional(),
  title: z.string().optional(),
  company: z.string().optional(),
  text: z.string().min(200),
});

export interface EvalCase {
  id: string;
  expected: Verdict;
  text: string;
  title?: string | null;
  company?: string | null;
}

export function summarise(
  results: { id: string; expected: Verdict; got: Verdict; score: number }[],
) {
  const matrix = Object.fromEntries(
    VERDICTS.map((e) => [e, Object.fromEntries(VERDICTS.map((y) => [y, 0]))]),
  ) as Record<Verdict, Record<Verdict, number>>;
  let agreed = 0;
  for (const r of results) {
    matrix[r.got][r.expected]++;
    if (r.got === r.expected) agreed++;
  }
  return { total: results.length, agreed, matrix };
}

function loadFixtures(): EvalCase[] {
  const dir = fileURLToPath(new URL("./fixtures", import.meta.url));
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      const x = fixtureSchema.parse(JSON.parse(readFileSync(`${dir}/${f}`, "utf8")));
      return { id: x.id, expected: x.my_verdict, text: x.text, title: x.title, company: x.company };
    });
}

async function main() {
  const url = process.env.DATABASE_URL;
  const email = process.env.ALLOWED_EMAIL;
  if (!url || !email) throw new Error("Set DATABASE_URL and ALLOWED_EMAIL");
  const { db, close } = createDb(url, { max: 2 });
  try {
    const userId = (await ensureUser(db, email)).id;
    const profile = await getActiveProfile(db, userId);
    if (!profile) throw new Error("No approved profile");
    const settings = await loadSettings(db, userId);

    // Labelled roles from the app (latest label per job).
    const labelled = await db
      .select({
        jobId: jobs.id,
        text: jobs.jdText,
        title: jobs.title,
        company: jobs.companyName,
        verdict: overrides.yourVerdict,
        at: overrides.createdAt,
      })
      .from(overrides)
      .innerJoin(evaluations, eq(evaluations.id, overrides.evaluationId))
      .innerJoin(jobs, eq(jobs.id, evaluations.jobId))
      .where(eq(overrides.userId, userId))
      .orderBy(desc(overrides.createdAt));
    const seen = new Set<string>();
    const fromDb: EvalCase[] = [];
    for (const l of labelled) {
      if (seen.has(l.jobId) || !l.text) continue;
      seen.add(l.jobId);
      fromDb.push({
        id: `job:${l.jobId.slice(0, 8)}`,
        expected: l.verdict,
        text: l.text,
        title: l.title,
        company: l.company,
      });
    }
    const cases = [...loadFixtures(), ...fromDb];
    if (!cases.length) throw new Error("No fixtures and no labelled roles yet");

    const ids = profileItemIds(profile.data.profile);
    const md = renderProfileMarkdown(profile.data.profile);
    const results = [];
    for (const c of cases) {
      const parsed = (
        await parseJob({
          db,
          userId,
          settings,
          jdText: c.text,
          hints: { title: c.title, company: c.company },
          inputRef: `eval:${c.id}`,
        })
      ).output;
      const res = await evaluateJob({
        db,
        userId,
        settings,
        profileMarkdown: md,
        profileVersion: profile.version,
        parsed,
        jdText: c.text,
        calibration: [],
        inputRef: `eval:${c.id}`,
      });
      const s = scoreEvaluation(res.output, parsed, settings, ids);
      results.push({ id: c.id, expected: c.expected, got: s.verdict, score: s.fitScore });
      console.log(
        `${s.verdict === c.expected ? "✓" : "✗"} ${c.id.padEnd(40)} you ${c.expected.padEnd(5)} evaluator ${s.verdict.padEnd(5)} ${s.fitScore}`,
      );
    }
    const sum = summarise(results);
    console.log(
      `\nAgreement: ${sum.agreed}/${sum.total} (${Math.round((sum.agreed / sum.total) * 100)}%)`,
    );
    console.log("Evaluator ↓ / you →", VERDICTS.join(" "));
    for (const e of VERDICTS)
      console.log(e.padEnd(6), VERDICTS.map((y) => String(sum.matrix[e][y]).padStart(5)).join(" "));
  } finally {
    await close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
