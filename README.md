# Check vibecode

Enter a website URL and get an estimate of whether it looks **human-coded**, **AI-generated**, or **both**.

The app fetches the page's public HTML and response headers, then scores them with fixed pattern-matching rules. The result is a heuristic estimate, not proof of how a site was built.

## Features

- Score from 0 to 100% AI, with a verdict
- Breakdown by utility-class density, builder signals, copy patterns and DOM craft
- Detection of common frameworks, hosts and site builders
- Suggestions to make a site look less templated
- Preview lab to edit copy and toggles and see how the score changes
- Scan history saved in your browser
- Copy and share a report

## How scoring works

| Category | Weight | What it looks at |
| --- | --- | --- |
| Utility Density | 34% | Share of Tailwind-style class names, default UI kit markers |
| Builder Signals | 30% | Fingerprints from Lovable, v0, Bolt, Replit, Framer, Webflow; default fonts |
| Copy Patterns | 16% | Stock marketing phrases |
| DOM Craft | 20% | Canvas/WebGL, inline SVGs, custom styles, page size |

| Score | Verdict |
| --- | --- |
| 0 to 37 | Human-Coded |
| 38 to 64 | Coded by Both |
| 65 to 100 | VibeCoded |

## Tech stack

React, TypeScript, Vite, Tailwind CSS and Express.

## Getting started

You need Node.js 22.12 or newer. No API keys are required.

```bash
git clone https://github.com/GunjanPatil-cloud/Check-Vibe-Code.git
cd Check-Vibe-Code
npm install
npm run dev
```

Open http://localhost:3000.

### Production

```bash
npm run build
NODE_ENV=production npm start
```

Set `PORT` to use a port other than 3000.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Build the frontend into `dist/` |
| `npm start` | Start the server |
| `npm run lint` | Type-check the project |
| `npm run clean` | Remove build output |

## API

`GET /api/analyze?url=example.com` returns the analysis as JSON.

## Project structure

```
├── server.ts          # Express server, page fetching and scoring
├── index.html
├── src/
│   ├── App.tsx        # Main interface
│   ├── PreviewLab.tsx # Preview and score simulator
│   ├── main.tsx
│   └── index.css
└── vite.config.ts
```

## Limitations

- Only the initial HTML is read, so content rendered by JavaScript is not analyzed.
- A page that merely mentions a builder (for example, a link to v0.dev) can be flagged as built with it.
- Some sites block automated requests.
- Requests are limited to 20 per minute per IP, and private network addresses are blocked.
