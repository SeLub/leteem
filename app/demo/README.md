# @leteem/demo

A minimal Vite + React + Tailwind v4 playground for `@leteem/ui-kit`. It renders
the kit's primitives and pure feature components on mock data, with a mock
`ThemeProvider`, so the kit can be exercised end-to-end without the full Leteem
backend or the frontend's app-coupled hooks.

The demo's Vite config has **no `mkcert`** (unlike the main `frontend`), so
`vite build` runs cleanly in restricted environments that cannot fetch the
GitHub API cert — this makes the demo a real build-verification entry point for
the kit.

## Run

From the repo root (workspace):

```sh
pnpm install
pnpm --filter @leteem/demo dev        # http://localhost:5173
pnpm --filter @leteem/demo build      # production build
pnpm --filter @leteem/demo typecheck
```

Or from `app/demo/` directly:

```sh
pnpm install      # links the workspace kit
pnpm dev
pnpm build
```

> If your environment enforces a supply-chain `minimumReleaseAge` policy, run
> `pnpm install` once at the repo root so the workspace lockfile is resolved
> against the policy. The demo does not ship its own lockfile.

## What it showcases

- **Primitives** (`ui/*`): `Button` variants/sizes, `Avatar`, `Switch`,
  `ResponsiveModal` (bottom-sheet on mobile, centered dialog on desktop).
- **Messaging** (`components/*`): `MessageInput`, `MessageList`,
  `MessageStatusIcon` (sending / sent / delivered / read states).
- **Auth & modals** (`components/auth/*`, `components/modals/*`):
  `MethodSelection`, `ThemeSelectorModal`, `HelpSupportModal`,
  `AccountRecoveredModal`.
- **Theming**: `besafe` / `leteem` / `minimal` themes via a mock
  `ThemeProvider` (the real provider in `frontend` is coupled to
  `useProfileSettings`; here we apply `data-theme` + `.dark` on `<html>`).
- **Toasts**: `<Toaster />` + `toast()` re-exported from the kit's `ui/sonner`.

## Mock data

`INITIAL_MESSAGES` plus a local `useState` message list — no backend, no socket
connection. Sending a message appends to local state and fires a `toast.success`.

## Layout

```
app/demo/
  package.json      # @leteem/demo — workspace package
  vite.config.ts    # react() + tailwindcss(), no mkcert
  tsconfig.json     # paths: @leteem/ui-kit/* -> ../../ui-kit/src/*
  index.html
  src/
    main.tsx        # StrictMode + createRoot
    styles.css      # @import the kit's styles.css
    App.tsx         # the showcase (MockThemeProvider + sections)
```

## Notes

- The demo declares `sonner` directly because the kit declares it as a peer
  dependency (toast singleton — see the kit's README).
- `vite` is pinned to `^7.1.7` to match the frontend's range and keep one
  workspace-wide resolution.
