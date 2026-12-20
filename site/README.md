# Building the Directory

Use Node.js 22 or newer and Python 3. Python supplies the local server and ZIP utility. From the repository root run the following commands.

```sh
npm ci
npm test
npm run preview
```

Open [the local site](http://127.0.0.1:4326/). While writing, run `npm run dev` instead of `npm run preview`. It rebuilds when anything in `curriculum/` or `site/` changes and reloads open browser tabs. A failed build appears in the browser. Otherwise regenerate with `npm run build` after edits. Only the generated `dist/` directory is published. No account credentials, environment files, Worker functions or database are needed.

The home page is [landing.md](../curriculum/landing.md), styled at the end of [style.css](style.css). The build only fills in the project and exercise counts. The roadmap itself lives at `/roadmap/`.

The generator reads Markdown from [curriculum](../curriculum/README.md), checks relative links, creates exercise navigation and writes the downloads. The site defaults to dark mode. The small mode script stores only the appearance preference. The home page also recognizes previous hash URLs using [legacy.json](legacy.json).

Cloudflare Pages uses the repository root, the build command `npm run build` and the output folder `dist`. Pull requests run the checks in GitHub Actions.
