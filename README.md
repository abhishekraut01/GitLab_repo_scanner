# GitLab Public Repository Risk Scanner

> **Status**: Project skeleton — cleaned up and ready for implementation.

---

## Current Project Structure

```
Metron_security_interview/
├── .env                        # DATABASE_URL, PORT only
├── .gitignore                  # node_modules, .env
├── package.json                # Express, Prisma, Pino, Zod, dotenv
├── package-lock.json
├── tsconfig.json               # Strict TS, ESM, NodeNext resolution
├── prisma.config.ts            # Prisma datasource config (reads DATABASE_URL)
│
├── prisma/
│   └── schema.prisma           # Generator + datasource only (no models yet)
│
└── src/
    ├── index.ts                # Server entry — connects DB, starts Express
    ├── app.ts                  # Express app — JSON/URL parsing, mounts /api/v1
    │
    ├── config/                 # (empty — ready for env/config validation)
    │
    ├── db/
    │   └── index.ts            # PrismaClient setup with PrismaPg adapter
    │
    ├── routes/
    │   └── index.routes.ts     # Root router — empty, ready for new routes
    │
    ├── controllers/            # (empty — Slack controllers removed)
    │
    ├── services/               # (empty — Slack auth service removed)
    │
    ├── middlewares/             # (empty — Slack verification middleware removed)
    │
    ├── types/                  # (empty — Slack rawBody type removed)
    │
    ├── validation/             # (empty — old user schema removed)
    │
    └── utils/
        ├── apiResponse.ts      # ApiResponse class — { success, statusCode, message, data }
        ├── appError.ts         # AppError class — extends Error with statusCode, isOperational
        ├── asyncHandler.ts     # Wraps async route handlers with Promise.resolve().catch(next)
        └── logger.ts           # Pino logger — pretty in dev, JSON in prod
```

## What Was Removed

| Category | Removed Items |
|---|---|
| **Controllers** | `slack.controller.ts`, `user.controller.ts` |
| **Routes** | `slack.routes.ts`, `user.routes.ts` |
| **Middlewares** | `verifySlackRequest.ts` (Slack signature verification) |
| **Services** | `auth.service.ts` (Slack permission check via `SlackPermission` model) |
| **Types** | `express.d.ts` (`rawBody` on `IncomingMessage` — only needed for Slack HMAC) |
| **Validation** | `user.schema.ts` (Slack-era user registration schema) |
| **Prisma Models** | `User`, `SnowflakeUser`, `AuditLog`, `SlackPermission` |
| **Prisma Migrations** | All 3 migration folders deleted |
| **Generated Code** | `src/generated/prisma/` — entire directory deleted |
| **Env Variables** | `SLACK_SIGNING_SECRET`, `SLACK_CLIENT_SECRET`, `SLACK_CLIENT_ID`, `SLACK_VERIFICATION_TOKEN` |

## What Remains (and Why)

| File | Purpose |
|---|---|
| `src/index.ts` | Server bootstrap — DB connect + listen |
| `src/app.ts` | Express app factory — middleware + route mounting |
| `src/db/index.ts` | PrismaClient with PrismaPg adapter (PostgreSQL) |
| `src/routes/index.routes.ts` | Empty root router at `/api/v1` |
| `src/utils/apiResponse.ts` | Standardized API response shape |
| `src/utils/appError.ts` | Custom operational error class |
| `src/utils/asyncHandler.ts` | Express async error boundary |
| `src/utils/logger.ts` | Structured logging with Pino |
| `prisma/schema.prisma` | Generator + datasource config (no models) |
| `prisma.config.ts` | Prisma config with env-based datasource URL |
| `tsconfig.json` | Strict TypeScript with ESM/NodeNext |
| `package.json` | Dependencies: express, prisma, pino, zod, dotenv |

## Installed Dependencies

### Runtime
- `express` v5 — HTTP framework
- `@prisma/client` + `@prisma/adapter-pg` — ORM with native PostgreSQL adapter
- `dotenv` — Env variable loading
- `pino` — Structured JSON logging
- `zod` v4 — Runtime schema validation

### Dev
- `@types/express`, `@types/node` — Type definitions
- `prisma` — CLI + migration tooling
- `typescript` v6 — Compiler

## Coding Style

- **Functional** — no classes for controllers/services/routes (utilities like `AppError` and `ApiResponse` are class-based by design)
- **`asyncHandler` pattern** — wraps all async route handlers
- **Zod validation** — `safeParse` with `AppError` throw on failure
- **Named exports** for controllers/services, **default exports** for routers/app
- **ESM** with `.js` extensions in imports (`"type": "module"`)

## Next Steps

> Define new Prisma models for GitLab scanning, run `prisma migrate`, then build out controllers/services/routes for the scanner.

---

⚠️ **Note**: `src/db/index.ts` imports from `../generated/prisma/client.js` which doesn't exist yet. Run `npx prisma generate` after adding models to `schema.prisma` to regenerate it.
