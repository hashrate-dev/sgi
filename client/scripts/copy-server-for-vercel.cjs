const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..", "..");
const src = path.join(root, "server", "dist");
const dest = path.join(__dirname, "..", "server", "dist");
const schemaSrc = path.join(root, "server", "src", "db", "schema-supabase.sql");
const schemaDest = path.join(dest, "db", "schema-supabase.sql");
if (fs.existsSync(src)) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true });
  if (fs.existsSync(schemaSrc)) {
    fs.mkdirSync(path.dirname(schemaDest), { recursive: true });
    fs.copyFileSync(schemaSrc, schemaDest);
  }
  console.log("Copied server/dist -> client/server/dist");
} else {
  console.warn("server/dist not found - run 'npm run build -w server' from project root first");
}

/** Paquetes que npm deja solo en server/node_modules no se resuelven desde client/server/dist en Vercel. */
const nestedSrc = path.join(root, "server", "node_modules");
const nestedDest = path.join(__dirname, "..", "server", "node_modules");
if (fs.existsSync(nestedSrc)) {
  fs.mkdirSync(nestedDest, { recursive: true });
  for (const name of fs.readdirSync(nestedSrc)) {
    if (name === "@types" || name === ".bin" || name === ".package-lock.json") continue;
    fs.cpSync(path.join(nestedSrc, name), path.join(nestedDest, name), { recursive: true });
  }
  console.log("Copied nested server/node_modules -> client/server/node_modules");
}
