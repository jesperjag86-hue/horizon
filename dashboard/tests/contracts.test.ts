/**
 * The board's side of the contracts in ../contracts (horizon/contracts): its task API accepts
 * what the contract allows and refuses what it forbids, answers in the contract's shape, and
 * reads the apps' flow as the contract describes it. The apps and the mail handler test their
 * side against the same files (tests/test_contracts.py).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { fetchAppFlow } from "@/lib/appFlow";
import { TASK_STATUSES } from "@/lib/constants";
import { createTaskSchema, serializeTask, updateTaskSchema } from "@/lib/taskApi";

// horizon/contracts; in the dev container it is mounted at /contracts (docker-compose.dev.yml)
const DIR = [process.env.HORIZON_CONTRACTS, path.resolve(__dirname, "../../contracts"), "/contracts"]
  .filter((d): d is string => !!d)
  .find((d) => { try { readFileSync(path.join(d, "tasks.openapi.yaml")); return true; } catch { return false; } });
if (!DIR) throw new Error("horizon/contracts not found: mount it (docker-compose.dev.yml) or set HORIZON_CONTRACTS");

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
for (const name of ["tasks", "app", "inbox"]) ajv.addSchema(parse(readFileSync(path.join(DIR, `${name}.openapi.yaml`), "utf8")), name);
const schema = (file: string, name: string) => ajv.getSchema(`${file}#/components/schemas/${name}`)!;
const tasks = parse(readFileSync(path.join(DIR, "tasks.openapi.yaml"), "utf8"));

describe("the task API (contracts/tasks.openapi.yaml)", () => {
  it("has the board's statuses", () => {
    expect(tasks.components.schemas.Status.enum).toEqual([...TASK_STATUSES]);
    expect(tasks.components.schemas.CreateTask.properties.status.enum).toEqual(createTaskSchema.shape.status.removeDefault().options);
  });

  const createOk = [
    { externalId: "mail-m7", title: "Three invoices", description: "Mail from a@b.dk received in Outlook.", status: "RECEIVED" },
    { externalId: "hiro-20261209-1a2b3c4d", title: "aviva.pdf", description: "From the mail …", status: "STAGED", mailTask: "mail-m7" },
    { externalId: "x", title: "y", result: "Total 1,250.00 EUR", resultUrl: "http://localhost:8001/runs/x", status: "READY" },
    { externalId: "x", title: "y" },
  ];
  const createBad = [
    { title: "no id" },
    { externalId: "x", title: "" },
    { externalId: "x", title: "y", status: "DONE" },
    { externalId: "x", title: "y", resultUrl: "not a url" },
    { externalId: "x", title: "t".repeat(301) },
  ];
  it("accepts every task the contract allows, and refuses what it forbids", () => {
    for (const body of createOk) {
      expect(schema("tasks", "CreateTask")(body), JSON.stringify(body)).toBe(true);
      expect(createTaskSchema.safeParse(body).success, JSON.stringify(body)).toBe(true);
    }
    for (const body of createBad) {
      expect(schema("tasks", "CreateTask")(body), JSON.stringify(body)).toBe(false);
      expect(createTaskSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });

  it("the same for updates", () => {
    const ok = [{ status: "RUNNING" }, { status: "READY", result: "ok", resultUrl: "http://h/runs/1" },
      { status: "DONE", completedBy: "anna@howden.test" }, { status: "FAILED", result: "Could not read the PDF" }];
    const bad = [{}, { status: "LOST" }, { completedBy: "" }];
    for (const body of ok) {
      expect(schema("tasks", "UpdateTask")(body), JSON.stringify(body)).toBe(true);
      expect(updateTaskSchema.safeParse(body).success, JSON.stringify(body)).toBe(true);
    }
    for (const body of bad) {
      expect(schema("tasks", "UpdateTask")(body), JSON.stringify(body)).toBe(false);
      expect(updateTaskSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });

  it("answers in the contract's shape", () => {
    const now = new Date();
    const answers = [
      serializeTask({ id: "c1", shortId: "by6f", externalId: "x", title: "y", description: null, result: null, resultUrl: null,
        status: "STAGED", statusAt: now, createdAt: now, readyAt: null, completedAt: null }),
      serializeTask({ id: "c2", externalId: "x", title: "y", description: "d", result: "r", resultUrl: "http://h/1",
        status: "DONE", createdAt: now, readyAt: now, completedAt: now, completedBy: { name: "Anna" } }),
    ];
    const valid = schema("tasks", "Task");
    for (const answer of answers) expect(valid(answer), JSON.stringify(valid.errors)).toBe(true);
  });
});

describe("the apps' flow (contracts/app.openapi.yaml)", () => {
  it("reads every event the contract allows", async () => {
    const flow = {
      app: "HIRO", run_id: "hiro-1", title: "aviva.pdf", status: "ready",
      events: [
        { at: "2026-12-09T10:00:00.000+00:00", kind: "received", title: "HIRO received it from the mail handler" },
        { at: "2026-12-09T10:00:01.250+00:00", kind: "llm", title: "dates: LLM call to groq (openai/gpt-oss-20b)", seconds: 1.2,
          detail: "1,950 tokens in, 120 tokens out", llm: { provider: "groq", model: "openai/gpt-oss-20b", input_tokens: 1950, output_tokens: 120 } },
      ],
    };
    const valid = schema("app", "Flow");
    expect(valid(flow), JSON.stringify(valid.errors)).toBe(true);
    const reply = await fetchAppFlow("HIRO", "hiro-1", {
      raw: "HIRO=http://hiro-runs:8001",
      fetchFn: (async () => new Response(JSON.stringify(flow))) as typeof fetch,
    });
    expect(reply.error).toBeNull();
    expect(reply.events.map((e) => e.kind)).toEqual(["received", "llm"]);
    expect(reply.events[1].llm?.input_tokens).toBe(1950);
  });
});
