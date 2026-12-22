// Writes a 24-photo content dir (ratios 0.5-10) to .out/e2e-many for the layout-shift check. Not a test.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

const root = '.out/e2e-many';
const ratios = [
    1.5, 0.5, 1, 10, 0.75, 2, 1.33, 3, 0.67, 1.78, 5, 0.8, 1.5, 0.6, 4, 1, 2.5, 0.9, 7, 1.25, 0.5, 1.6, 8, 0.7,
];

rmSync(root, { recursive: true, force: true });

const photos = ratios.map((r, i) => {
    const slug = `many-${String(i + 1).padStart(2, '0')}`;
    const width = 3000;
    const height = Math.round(width / r);

    mkdirSync(`${root}/photos/${slug}`, { recursive: true });

    writeFileSync(
        `${root}/photos/${slug}/photo.yaml`,
        `title: Many ${i + 1}\ndate: '2024-01-${String(i + 1).padStart(2, '0')}'\nalt: Test photo ${i + 1}\n`,
    );

    const url = (n) => `https://img.vancura.photos/${slug}-${n}-aaaaaaaa.jpg`;

    return {
        slug,
        width,
        height,
        hdr: false,
        thumbhash: '08UBBYB4eHiIh4d/d4eIhXeIUGoI',
        sources: [480, 960, 1600].map((w) => ({ w, url: url(w) })),
        og: url('og'),
        inputHash: 'h',
    };
});

writeFileSync(`${root}/manifest.json`, JSON.stringify({ version: 1, photos }));
writeFileSync(`${root}/albums.yaml`, '[]\n');
