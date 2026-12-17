import path from "node:path";
import { fileURLToPath } from "node:url";
import process from "node:process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";

/** Absolute path to the repository root. */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Where the human-editable, git-tracked pack sources live (one JSON file per document). */
export const SRC_PACKS = path.join(ROOT, "src", "packs");

/** Build output. Mirrors exactly what ships in the release zip. */
export const DIST = path.join(ROOT, "dist");

/** The parsed source manifest. */
export const MODULE = JSON.parse(await readFile(path.join(ROOT, "module.json"), "utf8"));

// Pick up a gitignored `.env.local` so each machine can name its own Foundry install.
if (existsSync(path.join(ROOT, ".env.local"))) process.loadEnvFile(path.join(ROOT, ".env.local"));

/**
 * Local Foundry data directory to deploy into, from the FOUNDRY_DATA env var or `.env.local`, e.g.
 * `FOUNDRY_DATA=/path/to/FoundryVTT/Data`. Undefined when unset; deploy refuses to run without it.
 */
export const FOUNDRY_DATA = process.env.FOUNDRY_DATA;

/** The deployed module directory inside the local Foundry install. */
export const DEPLOY_TARGET = FOUNDRY_DATA ? path.join(FOUNDRY_DATA, "modules", MODULE.id) : undefined;

/** Exit with instructions when no Foundry data directory has been configured. */
export function requireFoundryData() {
    if (DEPLOY_TARGET) return;
    console.error(
        "FOUNDRY_DATA is not set. Point it at your Foundry data directory, either in the environment or in a\n" +
            ".env.local file at the repository root:\n\n    FOUNDRY_DATA=/path/to/FoundryVTT/Data",
    );
    process.exit(1);
}

/**
 * The packs declared by the manifest, with their source and build directories resolved.
 *
 * @returns {{name: string, label: string, src: string, dist: string, deployed: string | undefined}[]}
 */
export function getPacks() {
    return MODULE.packs.map((pack) => ({
        name: pack.name,
        label: pack.label,
        src: path.join(SRC_PACKS, pack.name),
        dist: path.join(DIST, pack.path),
        deployed: DEPLOY_TARGET && path.join(DEPLOY_TARGET, pack.path),
    }));
}
