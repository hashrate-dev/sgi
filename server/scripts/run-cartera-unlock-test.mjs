import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const serverDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dbPath = path.join(os.tmpdir(), `hrs-cartera-unlock-${process.pid}.db`);

const env = {
  ...process.env,
  NODE_ENV: "test",
  SQLITE_PATH: dbPath,
  PORT: "18080",
};
delete env.SUPABASE_DATABASE_URL;
delete env.DATABASE_URL;

const tsxBin = path.join(serverDir, "..", "node_modules", ".bin", "tsx");
const result = spawnSync(tsxBin, ["--test", "src/carteraUnlock.test.ts"], {
  cwd: serverDir,
  env,
  stdio: "inherit",
});

for (const suffix of ["", "-wal", "-shm"]) {
  try {
    fs.unlinkSync(dbPath + suffix);
  } catch {
    /* tmp */
  }
}

process.exit(result.status ?? 1);
