# ihavesomework

ihavesomework is a browser-based workspace for calculators, converters, and file tools. It runs on static hosting and processes tool inputs on your device. Some media and OCR tools fetch libraries or models on first use.

| Workspace | What you can do |
| --- | --- |
| Calculators | Convert units, solve equations, and calculate dates and times |
| Data and text | Convert CSV, JSON, XML, YAML, and basic Excel workbooks, or format and compare text |
| Media and files | Edit images, audio, video, and PDFs, convert fonts and ebooks, and inspect archives |
| Career and office | Build résumés and business cards, and edit documents, spreadsheets, and presentations |

Use the searchable tool library to find a tool. Bookmarks, theme preferences, and drafts for supported editors persist in browser storage. See [Tool formats and limits](docs/tools.md) for details on supported inputs and outputs.

## Run locally

Use Node.js 24 and npm.

```sh
git clone https://github.com/asishrj91/ihavesomework.git
cd ihavesomework
npm ci
npm run dev
```

## Verify and deploy

```sh
npm run typecheck
npm test -- --run
npx playwright install --with-deps
npm run test:e2e
npm run build
```

The production build is in `dist/`. Run `npm run serve` to preview it locally. For deployment, serve the contents at the root of a static host and route application URLs to `index.html` after checking for a matching file. The included Dockerfile builds the app and serves it with Nginx.

```sh
docker build -t ihavesomework .
docker run --rm -p 8080:80 ihavesomework
```

See the [architecture guide](docs/architecture.md) for request flow, tool registration, and deployment boundaries. Published versions are listed on [GitHub Releases](https://github.com/asishrj91/ihavesomework/releases).

## License and attribution

The main application is MIT-licensed and derived from OmniTools. The original copyright and permission notice is in [LICENSE](LICENSE). The standalone Kindle and advanced font converters retain their own licenses, notices, and downloadable source archives. See [Tool formats and limits](docs/tools.md) for redistribution details. [OmniTools upstream](https://github.com/iib0011/omni-tools)
