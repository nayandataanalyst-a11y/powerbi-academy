// Turns a lessons file (window.LESSONS = [...]) into SQL you paste into
// Supabase > SQL Editor. Keep the lessons file OUT of this public repo
// (for example in private/lessons.js, which is git-ignored).
//
//   node scripts/lessons-to-sql.mjs private/lessons.js > private/lessons_seed.sql
import { readFileSync } from "node:fs";
import vm from "node:vm";

const file = process.argv[2];
if (!file) { console.error("Usage: node scripts/lessons-to-sql.mjs <lessons.js>"); process.exit(1); }
const sandbox = { window: {} };
vm.runInNewContext(readFileSync(file, "utf8"), sandbox);
const lessons = sandbox.window.LESSONS;
if (!Array.isArray(lessons)) { console.error("No window.LESSONS array found"); process.exit(1); }

// Public files are gone, so links to the handout become private-bucket links.
const fixLinks = (html) => html.replace(/href="([^"#:]+\.pdf)"(\s+target="_blank")?/g, 'href="#" data-file="$1"');
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const rows = lessons.map((l) => `  (${Number(l.id)}, ${q(l.title)}, ${Number(l.mins) || 10}, ${q(fixLinks(l.html))})`);
console.log(`insert into public.lessons (id, title, mins, html) values\n${rows.join(",\n")}\non conflict (id) do update set title = excluded.title, mins = excluded.mins, html = excluded.html;`);
