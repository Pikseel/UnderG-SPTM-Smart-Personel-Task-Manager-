import { execFileSync } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const [action, path] = process.argv.slice(2);
const isTest = action === "verify";
const hex = isTest ? randomBytes(32).toString("hex") : process.env.BACKUP_KEY;
if (!hex || !/^[a-fA-F0-9]{64}$/.test(hex))
  throw new Error("BACKUP_KEY must contain 64 hex characters");
const key = Buffer.from(hex, "hex");
const prefix = Buffer.from("SPTM1");
function pg(command, args, input) {
  return execFileSync(
    "docker",
    ["compose", "exec", "-T", "db", command, "-U", "sptm", ...args],
    { input, maxBuffer: 256 * 1024 * 1024 },
  );
}
function dump() {
  const raw = pg("pg_dump", ["-Fc", "--no-owner", "--no-acl", "sptm"]);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(prefix);
  const body = Buffer.concat([cipher.update(raw), cipher.final()]);
  return Buffer.concat([prefix, iv, cipher.getAuthTag(), body]);
}
function restore(archive) {
  if (!archive.subarray(0, 5).equals(prefix))
    throw new Error("Unknown archive");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    archive.subarray(5, 17),
  );
  decipher.setAAD(prefix);
  decipher.setAuthTag(archive.subarray(17, 33));
  const plain = Buffer.concat([
    decipher.update(archive.subarray(33)),
    decipher.final(),
  ]);
  const db = "sptm_restore_" + randomBytes(10).toString("hex");
  pg("createdb", [db]);
  try {
    pg(
      "pg_restore",
      [
        "--no-owner",
        "--no-acl",
        "--exit-on-error",
        "--single-transaction",
        "-d",
        db,
      ],
      plain,
    );
    const count = Number(
      pg("psql", [
        "-XAt",
        "-d",
        db,
        "-c",
        "SELECT count(*) FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations'",
      ]).toString(),
    );
    if (count < 30) throw new Error("Missing tables");
    pg("psql", [
      "-XAt",
      "-v",
      "ON_ERROR_STOP=1",
      "-d",
      db,
      "-c",
      'SELECT count(*) FROM "User"; SELECT count(*) FROM "Settings";',
    ]);
    console.log("Restored", count, "application tables to", db);
  } finally {
    if (isTest) pg("dropdb", [db]);
  }
}
if (isTest) restore(dump());
else if (action === "save" && path)
  writeFileSync(path, dump(), { flag: "wx", mode: 0o600 });
else if (action === "restore" && path) restore(readFileSync(path));
else throw new Error("Use save <file>, restore <file> or verify");
