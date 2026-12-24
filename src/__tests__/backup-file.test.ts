import { describe, expect, it } from "vitest"
import { NOT_A_BACKUP, readBackupStream } from "@/lib/backup-file"

const plain = (text: string) => new Response(text).body as ReadableStream<Uint8Array>
const gzip = (text: string) => plain(text).pipeThrough(new CompressionStream("gzip") as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)
// lines written the way the server writes them (Python json.dumps: '": ' and ', ')
const file = (lines: object[]) => gzip(lines.map((l) => JSON.stringify(l).replace(/":/g, '": ').replace(/,"/g, ', "')).join("\n") + "\n")

describe("readBackupStream", () => {
  it("reads the header and every collection", async () => {
    const info = await readBackupStream(file([
      { type: "backup", format: "cardagent-qdrant-backup", version: 1, id: "bk_1", created_at: "2026-12-24T10:00:00+00:00", origin: "export", collections: ["a", "b"] },
      { type: "collection", name: "a", vectors: { single: { size: 4, distance: "Cosine" } }, points: 2 },
      { type: "point", c: "a", id: 1, v: null, p: {} },
      { type: "point", c: "a", id: 2, v: null, p: {} },
      { type: "end", c: "a", points: 2 },
      { type: "collection", name: "b", vectors: { named: {} }, points: 0 },
      { type: "end", c: "b", points: 0 },
    ]))
    expect(info.id).toBe("bk_1")
    expect(info.origin).toBe("export")
    expect(info.collections).toEqual([{ name: "a", points: 2, vector_size: 4 }, { name: "b", points: 0, vector_size: null }])
  })
  it("refuses other files", async () => {
    await expect(readBackupStream(file([{ type: "something" }]))).rejects.toThrow(NOT_A_BACKUP)
    await expect(readBackupStream(plain("not gzip"))).rejects.toThrow(NOT_A_BACKUP)
  })
})
