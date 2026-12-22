// BotArena entry program (Node 22, standard library only).
//
// The app itself is the static site under game/ — plain HTML, CSS and ES
// modules that run in desktop Chrome with no build step and no network
// request. This program hands it in: it copies game/ and screenshots/ beside
// this file into /output and writes /output/dossier.json with make.fun's
// vendored game library, unchanged, under the scorer's caps. Running it twice
// writes the same bytes both times.
//
// Local check:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier, DossierError, type DossierCaps } from "./vendor/makefun-game.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

mkdirSync(out, { recursive: true });
cpSync(join(here, "game"), join(out, "game"), { recursive: true });
mkdirSync(join(out, "screenshots"), { recursive: true });
if (existsSync(join(here, "screenshots"))) {
  cpSync(join(here, "screenshots"), join(out, "screenshots"), { recursive: true });
}

// The dossier house's caps: at most 4 screenshots of 256 KiB, game/ within
// 993 entries and 48 MiB, paths within 1000 bytes, source text capped at
// 160 KiB inside the dossier.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, "dossier.json"), buildDossier(out, caps));
  console.log("BotArena dossier written to", join(out, "dossier.json"));
} catch (err) {
  if (err instanceof DossierError) {
    console.error("buildDossier refused this entry:", err.message);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
