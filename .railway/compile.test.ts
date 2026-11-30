import { createRailwayContext } from "railway/iac";
import { describe, expect, it } from "vitest";
import program from "./railway";

describe(".railway/railway.ts", () => {
  it("defines the five BRD services with the right schedules", async () => {
    const def = await program(createRailwayContext({ environment: "production" }), (name, d) => ({
      name,
      ...d,
    }));
    const resources = (def.resources ?? []).flat();
    const byName = Object.fromEntries(resources.map((r) => [r.name, r]));
    expect(Object.keys(byName).sort()).toEqual(
      ["Postgres", "cron-digest", "cron-discover", "web", "worker"].sort(),
    );
    const svc = (n: string) => byName[n] as { deploy?: Record<string, unknown> };
    expect(svc("cron-discover").deploy?.cronSchedule).toBe("0 14 * * *");
    expect(svc("cron-digest").deploy?.cronSchedule).toBe("0 15 * * *");
    expect(svc("web").deploy).toMatchObject({
      healthcheckPath: "/api/health",
      preDeployCommand: ["pnpm db:migrate", "pnpm db:seed"],
      startCommand: "pnpm --filter web start",
    });
  });
});
