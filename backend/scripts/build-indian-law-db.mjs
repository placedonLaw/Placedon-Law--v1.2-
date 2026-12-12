#!/usr/bin/env node
// Builds data/indian-law.db (SQLite FTS5) from GSMS-B/indian-legal-mcp raw JSON files.
// Usage: node scripts/build-indian-law-db.mjs <raw-data-dir>
//   e.g. node scripts/build-indian-law-db.mjs ~/PlacedOn/references/indian-legal-mcp/data/raw

import { DatabaseSync } from "node:sqlite";
import { existsSync, readFileSync, readdirSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";

const rawDirectoryArgument = process.argv[2]?.trim();
if (!rawDirectoryArgument) {
  console.error("Usage: node scripts/build-indian-law-db.mjs <raw-data-dir>");
  process.exit(1);
}
const RAW_DIR = resolve(rawDirectoryArgument);
if (!existsSync(RAW_DIR) || !statSync(RAW_DIR).isDirectory()) {
  console.error(`Raw corpus directory does not exist: ${RAW_DIR}`);
  process.exit(1);
}
if (!readdirSync(RAW_DIR).some((file) => file.endsWith(".json"))) {
  console.error(`Raw corpus directory contains no JSON files: ${RAW_DIR}`);
  process.exit(1);
}

const DB_PATH = join(import.meta.dirname, "..", "data", "indian-law.db");
const BUILD_DB_PATH = `${DB_PATH}.build-${process.pid}`;
mkdirSync(join(import.meta.dirname, "..", "data"), { recursive: true });
if (existsSync(BUILD_DB_PATH)) rmSync(BUILD_DB_PATH);

const MAPPING_FILES = new Set(["bns_to_ipc.json", "bnss_to_crpc.json", "bsa_to_iea.json",
  "ipc_to_bns.json", "crpc_to_bnss.json", "iea_to_bsa.json",
  "constitution_schedules.json", "constitution_appendices.json",
  "CONSTITUTION_DATASET.json"]);

const CORE_ACT_OVERRIDES = {
  "bharatiya_nyaya_sanhita_2023.json":  { code: "BNS",  name: "Bharatiya Nyaya Sanhita, 2023",  year: 2023, status: "current" },
  "bharatiya_nagarik_suraksha_sanhita_2023.json": { code: "BNSS", name: "Bharatiya Nagarik Suraksha Sanhita, 2023", year: 2023, status: "current" },
  "bharatiya_sakshya_adhiniyam_2023.json": { code: "BSA",  name: "Bharatiya Sakshya Adhiniyam, 2023", year: 2023, status: "current" },
  "indian_penal_code_1860.json":        { code: "IPC",  name: "Indian Penal Code, 1860",        year: 1860, status: "repealed", replacedBy: "BNS" },
  "code_of_criminal_procedure_1973.json": { code: "CRPC", name: "Code of Criminal Procedure, 1973", year: 1973, status: "repealed", replacedBy: "BNSS" },
  "indian_evidence_act_1872.json":      { code: "IEA",  name: "Indian Evidence Act, 1872",      year: 1872, status: "repealed", replacedBy: "BSA" },
  "code_of_civil_procedure_1908.json":  { code: "CPC",  name: "Code of Civil Procedure, 1908",  year: 1908, status: "current" },
  "motor_vehicles_act_1988.json":       { code: "MVA",  name: "Motor Vehicles Act, 1988",       year: 1988, status: "current" },
  "negotiable_instruments_act_1881.json": { code: "NIA", name: "Negotiable Instruments Act, 1881", year: 1881, status: "current" },
  "constitution_of_india.json":         { code: "COI",  name: "Constitution of India",           year: 1950, status: "current" },
};

const db = new DatabaseSync(BUILD_DB_PATH);
db.exec("PRAGMA journal_mode=WAL");
db.exec("PRAGMA synchronous=NORMAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS acts (
    act_code TEXT PRIMARY KEY,
    act_name TEXT NOT NULL,
    year INTEGER,
    status TEXT DEFAULT 'current',
    replaced_by TEXT,
    total_sections INTEGER DEFAULT 0
  )
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS sections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    act_code TEXT NOT NULL,
    chapter_number TEXT,
    chapter_title TEXT,
    section_number TEXT NOT NULL,
    section_title TEXT,
    text TEXT NOT NULL,
    FOREIGN KEY (act_code) REFERENCES acts(act_code)
  )
`);

db.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS sections_fts USING fts5(
  section_title, text, content=sections, content_rowid=id,
  tokenize='porter unicode61'
)`);

const insertAct = db.prepare(
  "INSERT OR REPLACE INTO acts (act_code, act_name, year, status, replaced_by, total_sections) VALUES (?, ?, ?, ?, ?, ?)"
);
const insertSection = db.prepare(
  "INSERT INTO sections (act_code, chapter_number, chapter_title, section_number, section_title, text) VALUES (?, ?, ?, ?, ?, ?)"
);

let totalSections = 0;
let totalActs = 0;

function parseConstitution(raw) {
  const sections = [];
  if (raw.preamble) sections.push({ section_number: "0", section_title: "Preamble", text: raw.preamble, chapter_number: null, chapter_title: null });
  for (const art of raw.articles || []) {
    sections.push({
      section_number: String(art.article_number || art.number || ""),
      section_title: art.title || art.article_title || "",
      text: art.text || art.content || "",
      chapter_number: art.part_number || art.part || null,
      chapter_title: art.part_title || null,
    });
  }
  return sections;
}

function parseFlatArray(raw, file) {
  return raw.map(item => ({
    section_number: String(item.section_number || item.Section || item.section || item.chunk_id || ""),
    section_title: item.section_title || item.title || "",
    text: item.text || item.section_desc || item.description || "",
    chapter_number: item.chapter_number || item.chapter || null,
    chapter_title: item.chapter_title || null,
  }));
}

for (const file of readdirSync(RAW_DIR).filter(f => f.endsWith(".json") && !MAPPING_FILES.has(f)).sort()) {
  const raw = JSON.parse(readFileSync(join(RAW_DIR, file), "utf-8"));
  const override = CORE_ACT_OVERRIDES[file];

  let actCode, actName, year, status, replacedBy, sections;

  if (override) {
    actCode = override.code;
    actName = override.name;
    year = override.year;
    status = override.status;
    replacedBy = override.replacedBy || null;

    if (file === "constitution_of_india.json") {
      sections = parseConstitution(raw);
    } else if (Array.isArray(raw)) {
      sections = parseFlatArray(raw, file);
    } else if (raw.sections) {
      sections = raw.sections;
    } else {
      console.warn(`Skipping ${file}: unrecognized format`);
      continue;
    }
  } else {
    actCode = raw.act_code;
    actName = raw.act_name || file.replace(/_/g, " ").replace(".json", "");
    year = raw.year || null;
    status = raw.status || "current";
    replacedBy = raw.replaced_by || null;
    sections = raw.sections || [];
  }

  if (!actCode || !sections.length) {
    console.warn(`Skipping ${file}: no act_code or sections`);
    continue;
  }

  insertAct.run(actCode, actName, year, status, replacedBy || null, sections.length);

  for (const s of sections) {
    const text = String(s.text || s.section_desc || s.description || "");
    if (!text) continue;
    insertSection.run(
      actCode,
      String(s.chapter_number || s.chapter || "") || null,
      s.chapter_title ? String(s.chapter_title) : null,
      String(s.section_number || s.section || ""),
      String(s.section_title || s.title || ""),
      text
    );
  }

  totalSections += sections.length;
  totalActs++;
  process.stdout.write(`\r${totalActs} acts, ${totalSections} sections...`);
}

// Rebuild FTS index
if (totalActs === 0 || totalSections === 0) {
  db.close();
  rmSync(BUILD_DB_PATH, { force: true });
  console.error("Corpus build produced zero Acts or sections; refusing to publish an empty database.");
  process.exit(1);
}
db.exec("INSERT INTO sections_fts(sections_fts) VALUES('rebuild')");

// Create indexes
db.exec("CREATE INDEX IF NOT EXISTS idx_sections_act ON sections(act_code)");
db.exec("CREATE INDEX IF NOT EXISTS idx_sections_num ON sections(act_code, section_number)");

db.close();

// Write a manifest for reproducibility verification
renameSync(BUILD_DB_PATH, DB_PATH);
const dbBytes = readFileSync(DB_PATH);
const sha256 = createHash("sha256").update(dbBytes).digest("hex");
const manifest = { built: new Date().toISOString(), source: RAW_DIR, acts: totalActs, sections: totalSections, sha256 };
writeFileSync(DB_PATH + ".manifest.json", JSON.stringify(manifest, null, 2) + "\n");
console.log(`\nDone: ${totalActs} acts, ${totalSections} sections → ${DB_PATH}`);
console.log(`Manifest: ${DB_PATH}.manifest.json (SHA-256: ${sha256.slice(0, 16)}…)`);
