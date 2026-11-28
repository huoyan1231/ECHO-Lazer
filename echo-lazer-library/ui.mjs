export function filterTracks(index, query) {
    const tracks = index?.tracks ?? [];
    const term = (query || '').trim().toLowerCase();
    if (!term) return tracks;
    return tracks.filter((track) => [track.title, track.artist]
        .some((value) => String(value || '').toLowerCase().includes(term)));
}

export function trackRef(track) {
    return {
        providerTrackId: track.id,
        title: track.title,
        artist: track.artist,
    };
}

export function displayTitle(track) {
    return `${track.artist} - ${track.title}${track.creator ? ` (${track.creator})` : ''}`;
}

export function durationLabel(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return '';
    const total = Math.round(seconds);
    const minutes = Math.floor(total / 60);
    return `${minutes}:${String(total % 60).padStart(2, '0')}`;
}

const text = (value, role = 'body', size) => ({
    type: 'text',
    text: String(value ?? ''),
    role,
    size,
});

const button = (label, method, options = {}) => ({
    type: 'button',
    action: { label, method, input: options.input },
    appearance: options.appearance ?? 'quiet',
    icon: options.icon,
    iconOnly: options.iconOnly,
    selected: options.selected,
});

export function homePage(ctx, state, actions) {
    const tracks = filterTracks(state.index, state.query);
    const start = (state.page - 1) * state.pageSize;
    const visible = tracks.slice(start, start + state.pageSize);
    const totalPages = Math.max(1, Math.ceil(tracks.length / state.pageSize));

    const header = {
        type: 'row',
        style: { gap: 8, justify: 'spaceBetween', align: 'center', borderBottom: true, paddingY: 6 },
        children: [
            text(`已索引 ${state.index?.tracks.length ?? 0} 首`, 'heading', 18),
            {
                type: 'row',
                style: { gap: 6 },
                children: [
                    button('播放全部', actions.playAll, { appearance: 'primary', icon: 'play' }),
                    button('设置', actions.toggleSettings, {
                        icon: 'settings',
                        iconOnly: true,
                        selected: state.showSettings,
                    }),
                ],
            },
        ],
    };

    const searchRow = {
        type: 'row',
        style: { gap: 6, align: 'end' },
        children: [
            { type: 'field', id: 'query' },
            button('搜索', actions.search, { appearance: 'primary', icon: 'search' }),
            button('上一页', actions.page, { input: { delta: -1 }, icon: 'left', iconOnly: true }),
            button('下一页', actions.page, { input: { delta: 1 }, icon: 'right', iconOnly: true }),
        ],
    };

    const left = {
        type: 'column',
        style: { grow: true, gap: 10 },
        children: [
            header,
            searchRow,
            text(state.index
                ? `第 ${state.page} / ${totalPages} 页`
                : '尚未建立索引，请打开右侧设置扫描曲库。', 'muted', 12),
        ],
    };

    const drawer = state.showSettings ? {
        type: 'column',
        style: { width: 320, surface: true, border: true, radius: 10, padding: 12, gap: 10 },
        children: [
            {
                type: 'row',
                style: { justify: 'spaceBetween', align: 'center' },
                children: [
                    text('设置', 'heading', 18),
                    button('关闭', actions.toggleSettings, { icon: 'close', iconOnly: true }),
                ],
            },
            text(state.index ? `当前索引：${state.index.tracks.length} 首` : '尚未建立索引。', 'muted', 12),
            text(state.index?.root || state.root || '', 'muted', 12),
            { type: 'field', id: 'root' },
            {
                type: 'row',
                style: { gap: 6 },
                children: [
                    button('应用目录', actions.root, { appearance: 'outline' }),
                    button('重新扫描', actions.rescan, { appearance: 'primary', icon: 'refresh' }),
                ],
            },
            text('修改目录或重新扫描前建议先关闭 osu!lazer。', 'muted', 11),
            ...(state.message ? [text(state.message, 'accent', 12)] : []),
        ],
    } : null;

    return {
        title: 'osu!lazer',
        fields: [
            { id: 'query', label: '搜索曲名 / 艺人', value: state.query || '' },
            { id: 'root', label: 'lazer 数据目录', value: state.root || '' },
        ],
        layout: {
            key: `${state.page}/${state.query}/${state.showSettings}`,
            maxWidth: 1120,
            body: {
                type: 'row',
                style: { gap: 12, nowrap: true },
                children: [left, ...(drawer ? [drawer] : [])],
            },
            grid: {
                minItemWidth: 560,
                maxColumns: 2,
                gap: 8,
                items: visible.map((track) => ({
                    type: 'column',
                    style: { surface: true, border: true, radius: 9, paddingX: 12, paddingY: 9, gap: 5 },
                    children: [
                        text(track.title, 'heading', 15),
                        text([track.artist, durationLabel(track.durationSeconds), track.audioExt]
                            .filter(Boolean).join(' · '), 'muted', 12),
                        {
                            type: 'row',
                            style: { gap: 6 },
                            children: [
                                button('播放', actions.play, { input: trackRef(track), icon: 'play' }),
                                button('加入队列', actions.append, { input: trackRef(track) }),
                            ],
                        },
                    ],
                })),
            },
        },
    };
}
