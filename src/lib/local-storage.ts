import fs from "fs/promises";
import path from "path";

const STORAGE_DIR = path.join(process.cwd(), ".local-uploads");

export async function saveLocalFile(key: string, data: Buffer): Promise<void> {
  const filePath = path.join(STORAGE_DIR, key);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, data);
}

/** Dev stand-in for a multipart upload; a stream that fails leaves no file. */
export async function saveLocalStream(key: string, body: AsyncIterable<Uint8Array>): Promise<number> {
  const filePath = path.join(STORAGE_DIR, key);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  let size = 0;
  try {
    const file = await fs.open(filePath, "w");
    try {
      for await (const chunk of body) {
        await file.write(chunk);
        size += chunk.length;
      }
    } finally {
      await file.close();
    }
    return size;
  } catch (error) {
    await fs.rm(filePath, { force: true });
    throw error;
  }
}

export async function readLocalFile(key: string): Promise<Buffer | null> {
  try {
    const filePath = path.join(STORAGE_DIR, key);
    return await fs.readFile(filePath);
  } catch {
    return null;
  }
}

export async function deleteLocalFile(key: string): Promise<void> {
  try {
    await fs.unlink(path.join(STORAGE_DIR, key));
  } catch {
    // already gone
  }
}

/** Every local file under a prefix (dev stand-in for an object listing). */
export async function listLocalFiles(prefix: string): Promise<{ key: string; lastModified: Date }[]> {
  const root = path.join(STORAGE_DIR, prefix);
  const out: { key: string; lastModified: Date }[] = [];
  async function walk(dir: string): Promise<void> {
    let entries: import("fs").Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await walk(full);
      else if (e.isFile()) {
        const st = await fs.stat(full);
        out.push({ key: path.relative(STORAGE_DIR, full).split(path.sep).join("/"), lastModified: st.mtime });
      }
    }
  }
  await walk(root);
  return out;
}

/** Size of a stored local file, or null when it does not exist. */
export async function statLocalFile(key: string): Promise<{ size: number } | null> {
  try {
    const st = await fs.stat(path.join(STORAGE_DIR, key));
    return st.isFile() ? { size: st.size } : null;
  } catch {
    return null;
  }
}
