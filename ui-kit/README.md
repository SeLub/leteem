# @leteem/ui-kit

Leteem messenger UI kit — design tokens, themes, UI primitives, and pure feature
components, extracted from the `frontend` app into a shareable workspace package.
The kit is structured for eventual publication to npm as `@leteem/ui-kit`.

## What's inside

```
ui-kit/
  src/
    index.ts          # barrel re-export
    styles.css        # base tokens + themes + tw-animate-css (host @imports this)
    themes/           # besafe / leteem / minimal theme CSS
    ui/               # primitives: avatar, button, button-variants, dialog,
                      # responsive-modal, sonner (Toaster + toast re-export), switch
    lib/              # utils (cn), colors
    hooks/            # use-media-query, theme-context, use-theme-context
    components/       # pure feature components (messaging, auth, modals)
```

## Install (workspace)

The kit is consumed as a `workspace:*` package by `frontend` and `app/demo`:

```jsonc
// frontend/package.json
{ "dependencies": { "@leteem/ui-kit": "workspace:*" } }
```

Subpath imports are resolved via the package `exports` map:

```ts
import { Button } from '@leteem/ui-kit/ui/button';
import { cn } from '@leteem/ui-kit/lib/utils';
import { Toaster, toast } from '@leteem/ui-kit/ui/sonner';
import { MessageList } from '@leteem/ui-kit/components/message-list';
import '@leteem/ui-kit/styles.css';
```

## Peer dependencies

The kit declares `react`, `react-dom`, and `sonner` as **peer dependencies**.
`sonner` is a peer because its toast store is a module singleton — the kit's
`<Toaster />` and the host app's `toast()` calls must share one `sonner`
instance, otherwise toasts fired from app code would never render in the kit's
`<Toaster />`. Declare `sonner` in the host package alongside the kit.

The remaining UI deps (`@radix-ui/*`, `class-variance-authority`, `clsx`,
`tailwind-merge`, `next-themes`, `vaul`, `framer-motion`, `lucide-react`,
`tw-animate-css`) are regular `dependencies` and resolve automatically.

## Styles

`styles.css` ships the design tokens, theme variables, and base layer. Import it
once in the host app's entry CSS:

```css
@import '@leteem/ui-kit/styles.css';
@source '@leteem/ui-kit';
```

`tw-animate-css` is bundled as a dependency, so animation utilities resolve
without the host declaring it.

## TypeScript

The host's `tsconfig.json` maps the subpath exports so IDE jump-to-definition
works before the package is published:

```jsonc
{ "compilerOptions": { "paths": { "@leteem/ui-kit/*": ["../ui-kit/src/*"] } } }
```

## Publishing to npm

The package is configured for publication:

- `files: ["src"]` — only source is published (no `tsconfig`, `node_modules`).
- `sideEffects: ["**/*.css"]` — bundlers keep the stylesheets, tree-shake the rest.
- `publishConfig.access: "public"` — scoped packages are restricted by default.
- `prepublishOnly: "tsc --noEmit"` — fails the publish on any type error.
- `exports` exposes `.`, `./styles.css`, `./ui/*`, `./lib/*`, `./hooks/*`,
  `./components/*`.

There is no build step — the kit ships TypeScript source, resolved by the
consumer's bundler (Vite / webpack / Rollup). `@leteem/ui-kit` is a scoped
public package; `npm publish` from the `ui-kit/` directory after `npm login`.

## Verification

```sh
pnpm --filter @leteem/ui-kit typecheck      # tsc --noEmit
pnpm --filter @leteem/demo build            # end-to-end build via the playground
```
