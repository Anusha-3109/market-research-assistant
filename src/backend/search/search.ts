import type { Client } from "@libsql/client";
import { ReportStore } from "@/backend/report/store";
import { itemsOf, type SearchItem } from "@/backend/search/match";

/** The server side of Search (Ctrl+K): the names in one account's saved reports. */

/** Every searchable name in the account's saved reports, newest report first. A report that no longer passes its checks is left out. */
export async function searchIndex(db: Client, userId: string): Promise<SearchItem[]> {
  const { rows } = await db.execute({
    sql: `SELECT r.id, p.updated_at FROM runs r JOIN reports p ON p.run_id = r.id WHERE r.user_id = ? ORDER BY p.updated_at DESC`,
    args: [userId],
  });
  const store = new ReportStore(db);
  const items: SearchItem[] = [];
  for (const row of rows) {
    try {
      const report = await store.loadReport(String(row.id));
      if (report) items.push(...itemsOf(report, String(row.updated_at)));
    } catch {
      // A stored report that fails today's checks is not offered; it still opens from the list.
    }
  }
  return items;
}
