/**
 * Extract compendium content back out to git-tracked JSON in `src/packs/`.
 *
 * This is the other half of the authoring loop: edit the compendiums inside Foundry, shut Foundry
 * down, then run this to turn the LevelDB databases back into reviewable, diffable files.
 *
 * Reads from the local Foundry install by default; pass `--from-dist` to extract from `dist/`
 * instead. Limit the run to specific packs by naming them: `npm run extract -- basic-weapons`
 *
 * Extraction stages into a scratch directory and only replaces the pack source once it has produced
 * something — see {@link extractOne}. Writing straight into `src/packs` would mean a failed or empty
 * read destroys the very files it was supposed to be capturing.
 */
import path from "node:path";
import process from "node:process";
import { readdir, writeFile } from "node:fs/promises";
import { extractPack } from "@foundryvtt/foundryvtt-cli";
import { emptyDir, ensureDir, move, pathExists, remove } from "fs-extra";

import { DEPLOY_TARGET, getPacks, requireFoundryData } from "./config.mjs";

const args = process.argv.slice(2);
const fromDist = args.includes("--from-dist");
const allowEmpty = args.includes("--allow-empty");
const only = args.filter((arg) => !arg.startsWith("--"));

if (!fromDist) requireFoundryData();

const packs = getPacks().filter((pack) => !only.length || only.includes(pack.name));

if (!packs.length) {
    console.error(`No packs matched ${only.join(", ")}.`);
    process.exit(1);
}

/**
 * Extract one pack, replacing its source only once the extraction has actually yielded documents.
 *
 * An empty result is treated as a failure whenever the pack currently has sources, because that is
 * indistinguishable from a database that failed to open — and silently emptying a pack's source is
 * far worse than refusing to. `--allow-empty` is the escape hatch for deliberately clearing a pack.
 *
 * @param {{name: string, src: string, dist: string, deployed: string}} pack - The pack to extract.
 * @returns {Promise<number>} How many documents were written.
 */
async function extractOne(pack) {
    const source = fromDist ? pack.dist : pack.deployed;
    const staging = `${pack.src}.extract-staging`;

    await remove(staging);
    await ensureDir(staging);

    try {
        await extractPack(source, staging, { log: true });
        const written = (await readdir(staging)).filter((file) => file.endsWith(".json"));
        const existing = (await pathExists(pack.src))
            ? (await readdir(pack.src)).filter((file) => file.endsWith(".json"))
            : [];

        if (!written.length && existing.length && !allowEmpty) {
            console.error(
                `${pack.name}: extraction produced nothing but the source holds ${existing.length} document(s).\n` +
                    `  Refusing to empty it. The database at ${source} is likely empty or unreadable.\n` +
                    `  Pass --allow-empty if you really do mean to clear this pack.`,
            );
            process.exit(1);
        }

        await emptyDir(pack.src);
        for (const file of written) await move(path.join(staging, file), path.join(pack.src, file));
        // Keep empty packs tracked by git.
        await writeFile(path.join(pack.src, ".gitkeep"), "");
        return written.length;
    } finally {
        await remove(staging);
    }
}

let extracted = 0;
for (const pack of packs) {
    const source = fromDist ? pack.dist : pack.deployed;
    if (!(await pathExists(source))) {
        console.log(`Skipped ${pack.name} (nothing at ${source})`);
        continue;
    }
    const count = await extractOne(pack);
    console.log(`Extracted ${pack.name}: ${count} document(s)`);
    extracted += 1;
}

if (!extracted && !fromDist) {
    console.error(`Nothing extracted. Is the module deployed to ${DEPLOY_TARGET}?`);
    process.exit(1);
}

console.log(`Extracted ${extracted} pack(s) to src/packs`);
process.exit(0);
