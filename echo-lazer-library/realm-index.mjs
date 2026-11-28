import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

const INDEX_VERSION = 2;

export function defaultDataRoot() {
    if (process.env.APPDATA) return join(process.env.APPDATA, 'osu');
    return join(homedir(), 'AppData', 'Roaming', 'osu');
}

export async function resolveDataRoot(ctx) {
    const saved = await ctx.storage.get('lazerRoot');
    if (typeof saved === 'string' && saved.trim()) return saved.trim();

    const root = defaultDataRoot();
    try {
        const text = await readFile(join(root, 'storage.ini'), 'utf8');
        const match = /^\s*FullPath\s*=\s*(.+?)\s*$/im.exec(text);
        if (match) {
            const custom = match[1].replace(/^["']|["']$/g, '').trim();
            if (custom && isAbsolute(custom)) return custom;
        }
    } catch {
        // storage.ini is optional; fall back to the default location.
    }
    return root;
}

async function realmStat(root) {
    const info = await stat(join(root, 'client.realm'));
    return { size: info.size, mtimeMs: Math.floor(info.mtimeMs) };
}

export async function loadIndex(ctx) {
    const path = join(ctx.dataRoot, 'lazer-index.json');
    try {
        const data = JSON.parse(await readFile(path, 'utf8'));
        if (data.version !== INDEX_VERSION || !Array.isArray(data.tracks)) return null;
        if (data.root !== await resolveDataRoot(ctx)) return null;
        const current = await realmStat(data.root);
        if (data.realmSize !== current.size || data.realmMtimeMs !== current.mtimeMs) return null;
        return data;
    } catch {
        return null;
    }
}

export async function buildIndex(ctx, rootOverride) {
    const root = rootOverride || await resolveDataRoot(ctx);
    const snapshot = join(ctx.dataRoot, 'client.snapshot.realm');
    await mkdir(ctx.dataRoot, { recursive: true });
    await copyFile(join(root, 'client.realm'), snapshot);

    let Realm;
    try {
        const module = await import('realm');
        Realm = module.default ?? module;
    } catch (error) {
        throw new Error(`缺少 realm npm 模块。请在插件目录执行 npm ci --omit=dev --no-bin-links，并确认 ECHO 内置 Node 版本兼容。原始错误：${error.message}`);
    }

    let realm;
    try {
        realm = await Realm.open({ path: snapshot, readOnly: true });

        const tracks = [];
        const seen = new Set();

        for (const set of realm.objects('BeatmapSet')) {
            const files = new Map();
            for (const usage of set.Files ?? []) {
                const filename = usage.Filename;
                const hash = usage.File?.Hash;
                if (typeof filename === 'string' && typeof hash === 'string') {
                    files.set(filename.toLowerCase(), { filename, hash });
                }
            }

            const candidates = [];
            for (const beatmap of set.Beatmaps ?? []) {
                const meta = beatmap.Metadata ?? {};
                const audioName = meta.AudioFile;
                if (typeof audioName !== 'string' || !audioName) continue;

                const audio = files.get(audioName.toLowerCase());
                if (!audio) continue;

                const backgroundName = meta.BackgroundFile;
                const background = typeof backgroundName === 'string'
                    ? files.get(backgroundName.toLowerCase())
                    : null;

                candidates.push({
                    audio,
                    background,
                    metaTitle: typeof meta.Title === 'string' && meta.Title ? meta.Title : 'Untitled',
                    difficultyName: typeof beatmap.DifficultyName === 'string' ? beatmap.DifficultyName.trim() : '',
                    artist: typeof meta.Artist === 'string' && meta.Artist ? meta.Artist : 'Unknown artist',
                    creator: meta.Author?.Username || '',
                    length: Number(beatmap.Length),
                });
            }

            // A set with several distinct audio files is usually a pack where the real
            // song name is stored in each difficulty's Version field.
            const distinctAudio = new Set(candidates.map((candidate) => candidate.audio.hash)).size;
            const useDifficultyAsTitle = distinctAudio > 1;

            for (const candidate of candidates) {
                if (seen.has(candidate.audio.hash)) continue;

                const title = useDifficultyAsTitle && candidate.difficultyName
                    ? candidate.difficultyName
                    : candidate.metaTitle;

                tracks.push({
                    id: candidate.audio.hash,
                    title,
                    artist: candidate.artist,
                    creator: candidate.creator,
                    audioHash: candidate.audio.hash,
                    audioExt: extensionOf(candidate.audio.filename),
                    coverHash: candidate.background?.hash || null,
                    coverExt: candidate.background ? extensionOf(candidate.background.filename) : null,
                    durationSeconds: Number.isFinite(candidate.length) && candidate.length > 0
                        ? candidate.length / 1000
                        : undefined,
                });
                seen.add(candidate.audio.hash);
            }
        }

        tracks.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
        const info = await realmStat(root);
        const data = {
            version: INDEX_VERSION,
            root,
            generatedAt: new Date().toISOString(),
            realmSize: info.size,
            realmMtimeMs: info.mtimeMs,
            tracks,
        };
        await writeFile(join(ctx.dataRoot, 'lazer-index.json'), JSON.stringify(data), 'utf8');
        return data;
    } finally {
        realm?.close?.();
    }
}

function extensionOf(filename) {
    const match = /\.[^.\\/]+$/.exec(filename || '');
    return match ? match[0].toLowerCase() : '';
}
