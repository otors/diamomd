# Diamo.md

## Create frontend project

First go into `apps` with

```bash
cd apps
```

Then decide the stack:

Choose `typescript` as the backing language.

### --> SvelteKit

```bash
pnpm dlx sv create web
```

### --> React + Vite

```bash
pnpm create vite web --template react-ts
```

### --> React + NextJS (Not Recommended)

```bash
pnpm create next-app web
```

### --> Angular (Not Recommended)

```bash
pnpm create @angular web
```

Then link the shared package:

```bash
cd web
pnpm add @diamomd/shared@workspace:*
cd ../..
```
