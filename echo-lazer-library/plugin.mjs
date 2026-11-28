import { buildIndex, loadIndex, resolveDataRoot } from './realm-index.mjs';
import { startRelay } from './relay.mjs';
import { displayTitle, filterTracks, homePage, trackRef } from './ui.mjs';

const state = {
    query: '',
    page: 1,
    pageSize: 48,
    message: '',
    index: null,
    root: '',
    showSettings: false,
};

let relay;

export async function activate(ctx) {
    const source = { plugin: ctx.pluginId, provider: 'lazer' };

    state.root = await resolveDataRoot(ctx);
    try {
        state.index = await loadIndex(ctx) ?? await buildIndex(ctx, state.root);
    } catch (error) {
        state.index = null;
        state.message = error.message;
    }

    relay = await startRelay(() => state.index);

    const base = () => `http://127.0.0.1:${relay.port}`;
    const coverUrl = (track) => track.coverHash ? `${base()}/cover/${track.coverHash}` : undefined;
    const catalogTrack = (track) => ({
        ...trackRef(track),
        album: track.title,
        coverUrl: coverUrl(track),
    });

    ctx.sources.registerProvider(source.provider, { title: 'osu!lazer' }, {
        search({ query, page, pageSize }) {
            const tracks = filterTracks(state.index, query);
            const size = Math.max(1, Math.min(24, pageSize || 12));
            const start = (Math.max(1, page) - 1) * size;
            return {
                tracks: tracks.slice(start, start + size).map(catalogTrack),
                hasMore: start + size < tracks.length,
            };
        },

        browse({ collectionId, page, pageSize }) {
            const tracks = state.index?.tracks ?? [];
            const size = Math.max(1, Math.min(24, pageSize || 12));
            const start = (Math.max(1, page) - 1) * size;

            if (collectionId === '__all__') {
                return {
                    collections: [],
                    tracks: tracks.slice(start, start + size).map(catalogTrack),
                    hasMore: start + size < tracks.length,
                };
            }

            if (!collectionId) {
                const artists = [...new Set(tracks.map((track) => track.artist).filter(Boolean))].sort();
                return {
                    collections: artists.slice(start, start + size).map((artist) => ({
                        id: artist,
                        title: artist,
                        kind: 'folder',
                        itemCount: tracks.filter((track) => track.artist === artist).length,
                    })),
                    tracks: [],
                    hasMore: start + size < artists.length,
                };
            }

            const matches = tracks.filter((track) => track.artist === collectionId);
            return {
                collections: [],
                tracks: matches.slice(start, start + size).map(catalogTrack),
                hasMore: start + size < matches.length,
            };
        },

        resolve({ providerTrackId }) {
            const track = state.index?.tracks.find((item) => item.id === providerTrackId);
            if (!track) throw new Error('找不到曲目，请先在插件页重新扫描 osu!lazer 曲库。');
            return {
                title: displayTitle(track),
                artist: track.artist,
                album: track.title,
                url: `${base()}/audio/${track.audioHash}`,
                cover: coverUrl(track),
                duration: track.durationSeconds,
            };
        },
    });

    const actions = {};

    actions.toggleSettings = ctx.pages.registerAction('lazer.toggle-settings', async () => {
        state.showSettings = !state.showSettings;
        return homePage(ctx, state, actions);
    });

    actions.playAll = ctx.pages.registerAction('lazer.play-all', async () => {
        if (!state.index?.tracks.length) throw new Error('请先扫描 osu!lazer 曲库。');
        await ctx.sources.playCollection(source.provider, '__all__');
        return null;
    });

    actions.root = ctx.pages.registerAction('lazer.root', async ({ fields }) => {
        const value = String(fields?.root ?? '').trim();
        if (value) {
            await ctx.storage.set('lazerRoot', value);
            state.root = value;
            state.index = null;
            state.page = 1;
            state.message = '目录已保存，请点击“重新扫描”。';
        }
        return homePage(ctx, state, actions);
    });

    actions.search = ctx.pages.registerAction('lazer.search', async ({ fields }) => {
        state.query = String(fields?.query ?? '');
        state.page = 1;
        return homePage(ctx, state, actions);
    });

    actions.rescan = ctx.pages.registerAction('lazer.rescan', async () => {
        try {
            state.index = await buildIndex(ctx, state.root);
            state.message = `扫描完成：${state.index.tracks.length} 首。`;
        } catch (error) {
            state.index = null;
            state.message = error.message;
        }
        state.page = 1;
        return homePage(ctx, state, actions);
    });

    actions.page = ctx.pages.registerAction('lazer.page', async ({ data }) => {
        const delta = Number(data?.delta ?? 0);
        const totalPages = Math.max(1, Math.ceil(filterTracks(state.index, state.query).length / state.pageSize));
        state.page = Math.min(totalPages, Math.max(1, state.page + delta));
        return homePage(ctx, state, actions);
    });

    const submit = (mode, track) => ctx.queue.submit({
        mode,
        tracks: [{ kind: 'source', source, track }],
    });

    actions.play = ctx.pages.registerAction('lazer.play', async ({ data }) => {
        await submit('play', data);
        return null;
    });

    actions.append = ctx.pages.registerAction('lazer.append', async ({ data }) => {
        await submit('append', data);
        return null;
    });

    ctx.pages.register('home', { title: 'osu!lazer' }, () => homePage(ctx, state, actions));
}

export function dispose() {
    relay?.close();
    relay = undefined;
}
