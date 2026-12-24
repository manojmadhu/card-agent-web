// Read what a backup file holds (header and collections) in the browser, before it is uploaded for a
// restore: the file is decompressed as a stream and only the header and "collection" lines are parsed.
// The server checks the whole file again before it restores anything.
import type { BackupCollection } from "@/api/types"

export interface BackupFileInfo {
  id?: string
  created_at?: string
  origin?: string
  note?: string
  collections: BackupCollection[]
}

export const NOT_A_BACKUP = "Not a card agent Qdrant backup file (.jsonl.gz downloaded from Backup & restore)."

export async function readBackupStream(gz: ReadableStream<Uint8Array>): Promise<BackupFileInfo> {
  let text: ReadableStream<string>
  try {
    text = gz
      .pipeThrough(new DecompressionStream("gzip") as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)
      .pipeThrough(new TextDecoderStream() as unknown as ReadableWritablePair<string, Uint8Array>)
  } catch {
    throw new Error(NOT_A_BACKUP)
  }
  const reader = text.getReader()
  let rest = ""
  let head: Record<string, unknown> | null = null
  const cols: BackupCollection[] = []
  const take = (line: string) => {
    if (!line.trim()) return
    if (!head) {
      try {
        head = JSON.parse(line)
      } catch {
        throw new Error(NOT_A_BACKUP)
      }
      if (head?.type !== "backup" || head?.format !== "cardagent-qdrant-backup") throw new Error(NOT_A_BACKUP)
      return
    }
    if (line.startsWith('{"type": "collection"')) {
      const c = JSON.parse(line)
      cols.push({ name: c.name, points: c.points, vector_size: c.vectors?.single?.size ?? null })
    }
  }
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      rest += value
      const parts = rest.split("\n")
      rest = parts.pop() ?? ""
      for (const p of parts) take(p)
    }
    take(rest)
  } catch (e) {
    throw e instanceof Error && e.message === NOT_A_BACKUP ? e : new Error(`${NOT_A_BACKUP} (${(e as Error).message})`)
  }
  if (!head) throw new Error(NOT_A_BACKUP)
  const h = head as Record<string, string>
  return { id: h.id, created_at: h.created_at, origin: h.origin, note: h.note, collections: cols }
}

export const readBackupFile = (file: Blob) => readBackupStream(file.stream() as ReadableStream<Uint8Array>)
