import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';

const CONTENT_TYPES = {
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
    '.wav': 'audio/wav',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
};

export async function startRelay(getIndex) {
    const server = createServer((req, res) => {
        handle(req, res, getIndex).catch(() => {
            if (!res.headersSent) res.writeHead(500);
            res.end();
        });
    });

    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });

    return {
        port: server.address().port,
        close: () => new Promise((resolve) => server.close(() => resolve())),
    };
}

async function handle(req, res, getIndex) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD' });
        res.end();
        return;
    }

    const url = new URL(req.url, 'http://127.0.0.1');
    const match = /^\/(audio|cover)\/([0-9a-f]{64})$/.exec(url.pathname);
    if (!match) {
        res.writeHead(404);
        res.end();
        return;
    }

    const index = getIndex();
    if (!index) {
        res.writeHead(503);
        res.end();
        return;
    }

    const kind = match[1];
    const hash = match[2];
    const track = index.tracks.find((item) => kind === 'audio'
        ? item.audioHash === hash
        : item.coverHash === hash);
    if (!track) {
        res.writeHead(404);
        res.end();
        return;
    }

    const ext = kind === 'audio' ? track.audioExt : track.coverExt;
    const filePath = join(index.root, 'files', hash[0], hash.slice(0, 2), hash);

    let info;
    try {
        info = await stat(filePath);
    } catch {
        res.writeHead(404);
        res.end();
        return;
    }

    let start = 0;
    let end = info.size - 1;
    let status = 200;

    const range = req.headers.range;
    if (range) {
        const parsed = /^bytes=(\d*)-(\d*)$/.exec(range);
        if (!parsed || (!parsed[1] && !parsed[2])) {
            rangeNotSatisfiable(res, info.size);
            return;
        }

        if (!parsed[1]) {
            const suffix = Number(parsed[2]);
            start = Math.max(0, info.size - suffix);
            end = info.size - 1;
        } else {
            start = Number(parsed[1]);
            end = parsed[2] ? Number(parsed[2]) : info.size - 1;
        }

        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)
            || start > end || start >= info.size || end >= info.size) {
            rangeNotSatisfiable(res, info.size);
            return;
        }
        status = 206;
    }

    const headers = {
        'Content-Type': CONTENT_TYPES[ext] || (kind === 'audio'
            ? 'application/octet-stream'
            : 'image/jpeg'),
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
    };
    if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${info.size}`;

    res.writeHead(status, headers);
    if (req.method === 'HEAD') {
        res.end();
        return;
    }

    createReadStream(filePath, { start, end })
        .on('error', () => res.destroy())
        .pipe(res);
}

function rangeNotSatisfiable(res, size) {
    res.writeHead(416, { 'Content-Range': `bytes */${size}` });
    res.end();
}
