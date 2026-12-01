/**
 * Railway Infrastructure as Code for JobPilot (BRD §6 "Railway services").
 *
 * Railway deprecated railway.json ("Config as Code"): new services cannot opt
 * into it and existing ones stop honouring it on 2027-01-01. This file is the
 * replacement. It is applied with the Railway CLI (>= 5.42.1), never on push:
 *
 *   railway link            # pick the JobPilot project
 *   railway config plan     # preview the diff
 *   railway config apply    # apply it
 *
 * Secrets are never written here: every secret uses preserve(), which keeps
 * the value you set in the Railway dashboard. The IaC API is in beta; if it
 * misbehaves, docs/DEPLOY.md has the same settings to enter by hand.
 */
import { defineRailway, github, postgres, preserve, project, service } from "railway/iac";

const REPO = "raavigautam/jobfinder";
const BRANCH = "main";

// Workers and crons run TypeScript through tsx, so they need no build step.
const NO_BUILD = "echo 'no build step: runs with tsx'";

// Close to Seattle; Postgres and every service share one region.
const REGIONS = { "us-west2": 1 };

export default defineRailway(() => {
  const db = postgres("Postgres", { region: "us-west2" }); // dashboard default name
  const DATABASE_URL = db.env.DATABASE_URL; // private-network URL

  const web = service("web", {
    regions: REGIONS,
    source: github(REPO, { branch: BRANCH }),
    build: { builder: "RAILPACK", buildCommand: "pnpm --filter web build" },
    start: "pnpm --filter web start",
    // Idempotent: applies new migrations, then ensures the ALLOWED_EMAIL user exists.
    preDeploy: ["pnpm db:migrate", "pnpm db:seed"],
    healthcheck: "/api/health",
    healthcheckTimeout: 120,
    deploy: { restartPolicyType: "ON_FAILURE", restartPolicyMaxRetries: 5 },
    env: {
      DATABASE_URL,
      AUTH_TRUST_HOST: "true",
      // Public origin; without it Auth.js sees the container's localhost:8080.
      AUTH_URL: "https://web-production-0360dbc7.up.railway.app",
      PORT: "8080", // the generated domain targets 8080
      AUTH_SECRET: preserve(),
      AUTH_GOOGLE_ID: preserve(),
      AUTH_GOOGLE_SECRET: preserve(),
      ALLOWED_EMAIL: preserve(),
      SHARE_TOKEN: preserve(),
      ANTHROPIC_API_KEY: preserve(),
    },
  });

  const worker = service("worker", {
    regions: REGIONS,
    source: github(REPO, { branch: BRANCH }),
    build: { builder: "RAILPACK", buildCommand: NO_BUILD },
    start: "pnpm worker",
    deploy: { restartPolicyType: "ALWAYS" },
    env: {
      DATABASE_URL,
      ALLOWED_EMAIL: preserve(),
      ANTHROPIC_API_KEY: preserve(),
      RESEND_API_KEY: preserve(),
    },
  });

  // Cron services: Railway starts them on schedule (UTC); they must exit.
  const cronDiscover = service("cron-discover", {
    regions: REGIONS,
    source: github(REPO, { branch: BRANCH }),
    build: { builder: "RAILPACK", buildCommand: NO_BUILD },
    start: "pnpm job:discover",
    deploy: { cronSchedule: "0 14 * * *", restartPolicyType: "NEVER" }, // 06:00 PST
    env: { DATABASE_URL, ALLOWED_EMAIL: preserve(), ANTHROPIC_API_KEY: preserve() },
  });

  const cronDigest = service("cron-digest", {
    regions: REGIONS,
    source: github(REPO, { branch: BRANCH }),
    build: { builder: "RAILPACK", buildCommand: NO_BUILD },
    start: "pnpm job:digest",
    deploy: { cronSchedule: "0 15 * * *", restartPolicyType: "NEVER" }, // 07:00 PST
    env: { DATABASE_URL, ALLOWED_EMAIL: preserve() },
  });

  return project("jobpilot", { resources: [db, web, worker, cronDiscover, cronDigest] });
});
