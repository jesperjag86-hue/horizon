import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { SHORT_ID_ALPHABET, backfillShortIds, newShortId, parseShortId, randomShortId } from "@/lib/shortId";

describe("short task ids", () => {
  it("are 4 easy characters", () => {
    for (let i = 0; i < 200; i++) expect(randomShortId()).toMatch(/^[23456789abcdefghjkmnpqrstuvwxyz]{4}$/);
    expect(SHORT_ID_ALPHABET).not.toMatch(/[01ilo]/);
  });

  it("are found however they are typed", () => {
    expect(parseShortId(" #By6F ")).toBe("by6f");
    expect(parseShortId("by6f")).toBe("by6f");
    expect(parseShortId("invoice.pdf")).toBeNull();
    expect(parseShortId("b0o1")).toBeNull(); // look-alikes are never used
  });

  it("are unique, and older tasks get one", async () => {
    const app = await db.aiApp.findFirstOrThrow();
    const a = await db.task.create({ data: { appId: app.id, externalId: "sid-a", title: "a.pdf", shortId: await newShortId() } });
    const b = await db.task.create({ data: { appId: app.id, externalId: "sid-b", title: "b.pdf" } }); // from before short ids
    expect(await backfillShortIds()).toBeGreaterThanOrEqual(1);
    const after = await db.task.findUniqueOrThrow({ where: { id: b.id } });
    expect(after.shortId).toMatch(/^[a-z2-9]{4}$/);
    expect(after.shortId).not.toBe(a.shortId);
  });
});
