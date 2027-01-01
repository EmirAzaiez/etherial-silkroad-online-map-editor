// @ts-nocheck
/**
 * Parser + serializer for effectenvsnd.txt (cp949/euc-kr, hierarchical format).
 * Used to list available sound profiles for the RegionSound and Music editors.
 *
 * Format (hierarchical tags):
 *   <1> ProfileName
 *       "MusicFile.ogg"
 *       <2> PeriodName (낮=day, 밤=night)
 *           <3> "ambient.wav" rangeMin~rangeMax
 *
 * Returns a Map of profile name → { name, music, periods[] }
 */

/**
 * Parse effectenvsnd.txt content.
 * @param {string} text - Decoded file content
 * @returns {Map<string, { name: string, music: string, periods: Array<{ name: string, ambients: Array<{ wav: string, range: string }> }> }>}
 */
export function parseEffectEnvSnd(text) {
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const profiles = new Map();

    let currentProfile = null;
    let currentPeriod = null;
    let expectMusic = false;

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();
        if (trimmed.length === 0 || trimmed.startsWith('//')) continue;

        // <1> ProfileName
        const m1 = trimmed.match(/^<1>\s+(.+)$/);
        if (m1) {
            const name = m1[1].trim();
            currentProfile = { name, music: '', periods: [] };
            currentPeriod = null;
            profiles.set(name, currentProfile);
            expectMusic = true;
            continue;
        }

        // Music line (first quoted string after <1>)
        if (expectMusic && currentProfile) {
            const mMusic = trimmed.match(/^"([^"]+)"/);
            if (mMusic) {
                currentProfile.music = mMusic[1];
                expectMusic = false;
                continue;
            }
        }

        // <2> PeriodName
        const m2 = trimmed.match(/^<2>\s+(.+)$/);
        if (m2 && currentProfile) {
            const name = m2[1].trim();
            currentPeriod = { name, ambients: [] };
            currentProfile.periods.push(currentPeriod);
            expectMusic = false;
            continue;
        }

        // <3> "ambient.wav" range
        const m3 = trimmed.match(/^<3>\s+"([^"]+)"\s+(.+)$/);
        if (m3 && currentPeriod) {
            currentPeriod.ambients.push({
                wav: m3[1],
                range: m3[2].trim(),
            });
            continue;
        }
    }

    return profiles;
}

/**
 * Serialize effectenvsnd profiles back to text.
 *
 * With `baseText` (the file as last read or written) the file is patched, not
 * regenerated: a profile block whose data is unchanged is kept verbatim, a
 * music-only change rewrites just the quoted file name, any other change
 * regenerates that block, and profiles the base doesn't have are appended.
 * Blocks for names missing from `profiles` are kept (nothing deletes a sound
 * profile). Without a base the whole file is generated.
 *
 * The base used to be a module-level copy of the file as first loaded, used
 * only when the caller passed the set of new profile names: edits to existing
 * profiles were never written, and a profile created and saved once was
 * dropped again by the next save (the set had been cleared by then).
 * @param {Map} profiles - Map of profileName → { name, music, periods[] }
 * @param {string|null} [baseText] - Current file content, if any
 * @returns {string}
 */
export function serializeEffectEnvSnd(profiles, baseText = null) {
    if (typeof baseText !== 'string' || baseText.length === 0) {
        let out = '';
        for (const [, p] of profiles) out += generateProfileBlock(p, '\n');
        return out;
    }

    const eol = baseText.includes('\r\n') ? '\r\n' : '\n';
    const { preamble, blocks } = splitProfileBlocks(baseText);
    const lastIndexByName = new Map();
    blocks.forEach((block, i) => lastIndexByName.set(block.name, i));

    let out = preamble;
    blocks.forEach((block, i) => {
        const p = profiles.get(block.name);
        // Earlier duplicates are shadowed by the last block of the same name
        // (the parser keeps the last one), so only that one reflects `p`.
        if (!p || lastIndexByName.get(block.name) !== i) {
            out += block.text;
            return;
        }
        const parsed = parseEffectEnvSnd(block.text).get(block.name);
        if (parsed && samePeriods(parsed.periods, p.periods)) {
            if (parsed.music === p.music) {
                out += block.text;
                return;
            }
            const patched = replaceMusic(block.text, p.music);
            if (patched !== null) {
                out += patched;
                return;
            }
        }
        out += generateProfileBlock(p, eol);
    });

    for (const [name, p] of profiles) {
        if (lastIndexByName.has(name)) continue;
        if (!out.endsWith('\n')) out += eol;
        out += eol + generateProfileBlock(p, eol);
    }
    return out;
}

function generateProfileBlock(p, eol) {
    let out = `<1>\t${p.name}\t\t\t\t${eol}`;
    out += `\t"${p.music}"\t\t\t\t${eol}`;
    for (const period of p.periods) {
        out += `\t<2>\t${period.name}\t\t\t${eol}`;
        for (const amb of period.ambients) {
            out += `\t\t\t<3>\t"${amb.wav}"\t${amb.range}${eol}`;
        }
        out += `\t\t\t\t\t${eol}`;
    }
    out += `\t\t\t\t\t${eol}`;
    return out;
}

/** Cut the text at each `<1>` line; each block runs up to the next one. */
function splitProfileBlocks(text) {
    const lines = text.split(/(?<=\n)/);
    let preamble = '';
    const blocks = [];
    for (const line of lines) {
        const trimmed = line.trim();
        const m1 = trimmed.startsWith('//') ? null : trimmed.match(/^<1>\s+(.+)$/);
        if (m1) blocks.push({ name: m1[1].trim(), text: line });
        else if (blocks.length) blocks[blocks.length - 1].text += line;
        else preamble += line;
    }
    return { preamble, blocks };
}

/** Swap the quoted file name on the block's music line (null: no music line). */
function replaceMusic(blockText, music) {
    const lines = blockText.split(/(?<=\n)/);
    // Same rule as the parser: the first quoted line after <1>, before any <2>.
    for (let i = 1; i < lines.length; i++) {
        const trimmed = lines[i].trim();
        if (trimmed.length === 0 || trimmed.startsWith('//')) continue;
        if (/^<2>\s+/.test(trimmed)) return null;
        if (/^"([^"]+)"/.test(trimmed)) {
            lines[i] = lines[i].replace(/"[^"]+"/, () => `"${music}"`);
            return lines.join('');
        }
    }
    return null;
}

function samePeriods(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i].name !== b[i].name || a[i].ambients.length !== b[i].ambients.length) return false;
        for (let j = 0; j < a[i].ambients.length; j++) {
            const x = a[i].ambients[j];
            const y = b[i].ambients[j];
            if (x.wav !== y.wav || x.range !== y.range) return false;
        }
    }
    return true;
}
