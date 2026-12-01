# qa-forms-v2

Plant QA log sheets, rebuilt from a blank start and grown part by part. The retired v1 application is not part of this repository.

AI agents and contributors must start with [`CLAUDE.md`](CLAUDE.md). It links the feature map, architecture, decisions, and required change history shared by Codex and Claude.

## Run it

```
node server.js
```

Then open http://localhost:8080. Nothing to install.

This root application is the approved v2 product interface. Backend integration must preserve and extend it rather than replace its design.

## Vercel frontend

Production frontend: https://qa-forms-khaki.vercel.app

`vercel.json` configures Vercel to build the approved root interface with `node build-static.js` and publish `_site/`. The current production release was deployed directly because the Vercel GitHub integration is not installed for this repository; automatic deployment from `main` remains pending. The frontend is read-only until the Supabase submission flow is connected, so form data entered in the browser is not saved yet.

## Backend foundation

The Next.js and Supabase backend foundation is in `app/`:

```
cd app
npm install
copy .env.example .env.local
npm run dev
```

Its safe health endpoint is http://localhost:3000/api/health. There is intentionally no separate home page at port 3000. Local Supabase is configured at the repository root, and the ignored `app/.env.local` connects this workspace to the dedicated hosted `qa-forms` project. See `docs/ARCHITECTURE.md` and `CLAUDE.md` before making changes.

## Folders

- `products/<Brand>/<Product>/`: one folder per product. `product.json` holds its name, pack size, item number and display order; every other `.json` file in the folder is a log sheet for that product.
- `plant/`: plant-wide log sheets that aren't tied to one product (SSOP, receiving, shipping).
- `forms/samples/`: the library of log sheets. "Add log sheet" in the app copies one from here into a folder.
- `docs/`: the earlier build plan and mockups, for reference.
