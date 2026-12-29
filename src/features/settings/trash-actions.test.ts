import { beforeEach, describe, expect, it, vi } from "vitest";

const { getUser, from, rpc } = vi.hoisted(() => ({ getUser: vi.fn(), from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser }, from, rpc }) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

import { fakeTable } from "@/test-utils/fake-supabase";
import { deleteTransactionForever, emptyTrash, noteRestore, restoreTransaction, restoreTrashItem } from "./trash-actions";

const ID = "7d3f2a4e-1b2c-4d5e-8f90-123456789abc";

describe("trash: actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
    rpc.mockResolvedValue({ error: null });
  });

  it("restoreTrashItem: a plan limit returns with its kind, and a missing snapshot with a reason", async () => {
    rpc.mockResolvedValueOnce({ error: { message: "limit_free:habits" } });
    expect(await restoreTrashItem(ID)).toMatchObject({ ok: false, limit: "habits" });
    rpc.mockResolvedValueOnce({ error: { code: "P0002", message: "trash_item_not_found" } });
    expect(await restoreTrashItem(ID)).toEqual({ ok: false, message: "Tej pozycji nie ma już w Koszu." });
    expect(await restoreTrashItem(ID)).toEqual({ ok: true });
    expect((await restoreTrashItem("zle")).ok).toBe(false);
    expect(rpc).toHaveBeenCalledTimes(3);
  });

  it("deleteTransactionForever touches only an own transaction in the trash that is not a renewal", async () => {
    const table = fakeTable({ data: [] });
    from.mockReturnValue(table);
    expect((await deleteTransactionForever(ID)).ok).toBe(false);
    expect(table.eq).toHaveBeenCalledWith("user_id", "u1");
    expect(table.not).toHaveBeenCalledWith("deleted_at", "is", null);
    expect(table.is).toHaveBeenCalledWith("renewal_date", null);
  });

  it.each([
    { live: [], change: { deleted_at: null } },
    { live: [{ id: "other" }], change: { deleted_at: null, point_id: null } },
  ])("a restored payment of a point paid again ($live.length) is not a second payment of it", async ({ live, change }) => {
    const saved = fakeTable({ data: null, error: null });
    from.mockReturnValueOnce(fakeTable({ data: { point_id: "p1" }, error: null })).mockReturnValueOnce(fakeTable({ data: live, error: null })).mockReturnValueOnce(saved);
    expect(await restoreTransaction(ID)).toEqual({ ok: true });
    expect(saved.update).toHaveBeenCalledWith(change);
  });

  it("an expense of a deleted trip comes back as one of the month, so erasing the trip does not take it", async () => {
    const saved = fakeTable({ data: null, error: null });
    from.mockReturnValueOnce(fakeTable({ data: { point_id: null, trips: { deleted_at: "2026-11-01" } }, error: null })).mockReturnValueOnce(saved);
    expect(await restoreTransaction(ID)).toEqual({ ok: true });
    expect(saved.update).toHaveBeenCalledWith({ deleted_at: null, outside: false });
  });

  it("emptyTrash requires an ISO moment", async () => {
    expect((await emptyTrash("wczoraj")).ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
    expect(await emptyTrash("2026-12-16T12:00:00.000Z")).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("empty_trash", { p_before: "2026-12-16T12:00:00.000Z" });
  });

  it("noteRestore: a log error does not throw", async () => {
    from.mockReturnValue(fakeTable({ data: null, error: { message: "x" } }));
    expect(await noteRestore("Medytacja")).toEqual({ id: null });
  });

  it("without a session redirects", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    await expect(emptyTrash("2026-12-16T12:00:00Z")).rejects.toThrow("REDIRECT:/logowanie");
  });
});
