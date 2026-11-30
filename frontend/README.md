# Autohub Continuity — Frontend (prototype)

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS v4 · Framer Motion · Lucide.
Dummy data only.

```bash
npm install
npm run dev        # http://localhost:3000
npm run build && npm start
```

## Structure

```
src/
  app/
    layout.tsx            Root layout, Inter font
    globals.css           Design tokens (crimson brand, sage accents), type scale, utilities
    (app)/                Authenticated area, wrapped in AppLayout
  components/
    layout/               AppLayout, Sidebar (collapsible + mobile drawer), TopBar (glass header)
    ui/                   Card, Modal, FormControls, Badge, Avatar, ProgressBar, Pagination, Table, EmptyState, PageHeader
  config/navigation.ts    Sidebar items, filtered by role
  services/apiClient.ts   Mock ↔ API switch (NEXT_PUBLIC_DATA_SOURCE)
  mocks/                  Dummy data
  types/                  Shared types (mirror NestJS DTOs)
  lib/cn.ts               className helper
```

## Mock → real API

Screens import feature services from `@/services/*` only. Each service has a `mock` and an `api`
implementation chosen with `selectSource()`. Set `NEXT_PUBLIC_DATA_SOURCE=api` and
`NEXT_PUBLIC_API_BASE_URL` to point at the NestJS backend. No changes to the screens are needed.
