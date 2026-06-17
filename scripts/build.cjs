const path = require('node:path');
const fs = require('node:fs/promises');
const esbuild = require('esbuild');
const pkg = require('../package.json');

const rootDir = path.resolve(__dirname, '..');
const entryPoint = path.join(rootDir, 'src', 'js', 'pgraph.js');
const styleEntryPoint = path.join(rootDir, 'src', 'scss', 'pgraph.scss');
const themeDir = path.join(rootDir, 'src', 'scss', 'themes');
const banner = `/*! ${pkg.name} v${pkg.version} | ${pkg.author} | ${pkg.license} */`;

async function buildStyle(entry, outputName) {
    await esbuild.build({
        entryPoints: [entry],
        outfile: path.join(rootDir, 'dist', outputName),
        bundle: false,
        minify: true,
        sourcemap: true,
        loader: {
            '.scss': 'css',
        },
        legalComments: 'none',
        banner: {
            css: banner,
        },
    });
}

async function build() {
    await fs.mkdir(path.join(rootDir, 'dist'), { recursive: true });
    await fs.copyFile(entryPoint, path.join(rootDir, 'dist', 'pgraph.js'));

    await esbuild.build({
        entryPoints: [entryPoint],
        outfile: path.join(rootDir, 'dist', 'pgraph.min.js'),
        bundle: false,
        minify: true,
        sourcemap: true,
        target: ['es2017'],
        legalComments: 'none',
        banner: {
            js: banner,
        },
    });

    await buildStyle(styleEntryPoint, 'pgraph.css');

    const themeFiles = await fs.readdir(themeDir);
    await Promise.all(themeFiles
        .filter((fileName) => fileName.endsWith('.scss'))
        .map((fileName) => buildStyle(
            path.join(themeDir, fileName),
            fileName.replace(/\.scss$/, '.css'),
        )));
}

build().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
