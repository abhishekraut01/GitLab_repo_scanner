# GitLab Public Repository Risk Scanner

A REST API tool that takes a GitLab username or group name, fetches their public repositories via GitLab API v4, scans each repo for security risks (sensitive files, exposed secrets, missing metadata), stores results in PostgreSQL via Prisma, and returns results via REST API.

Scans run **asynchronously** — the API returns a scan ID immediately and the client polls for status updates.

---

## 1. Project Structure

```
├── .env                          # Environment variables (DATABASE_URL, PORT)
├── .gitignore                    # Git ignore rules
├── package.json                  # Dependencies and scripts
├── tsconfig.json                 # TypeScript compiler config (ESM, strict, NodeNext)
├── prisma.config.ts              # Prisma config — datasource URL from env
├── prisma/
│   └── schema.prisma             # Database models: Scan, Project, Issue
├── src/
│   ├── index.ts                  # Server entry — connects DB, starts Express on PORT
│   ├── app.ts                    # Express app — JSON parsing, routes, 404 handler, error handler
│   ├── config/
│   │   └── env.ts                # Typed env config with getEnvVar() helper
│   ├── db/
│   │   └── index.ts              # Prisma client instance (PrismaPg adapter)
│   ├── controllers/
│   │   └── scan.controller.ts    # 4 controllers: start scan, get scans, get by id, get report
│   ├── services/
│   │   ├── gitlab.service.ts     # GitLab API v4 client — fetch projects, tree, file content
│   │   └── scanner.service.ts    # Core scan logic — sensitive files, secrets, metadata checks
│   ├── routes/
│   │   ├── index.routes.ts       # Root router — mounts /scans
│   │   └── scan.routes.ts        # Scan routes — POST /, GET /, GET /:id, GET /:id/report
│   ├── validation/
│   │   └── scan.schema.ts        # Zod schema for scan input (target + type)
│   ├── middlewares/
│   │   └── globalErrorHandler.middleware.ts  # Handles AppError, ZodError, and unknown errors
│   ├── utils/
│   │   ├── apiResponse.ts        # ApiResponse class for consistent JSON responses
│   │   ├── appError.ts           # AppError class extending Error with statusCode
│   │   ├── asyncHandler.ts       # Wraps async controllers to catch errors
│   │   └── logger.ts             # Pino logger with pino-pretty in dev
│   ├── types/                    # (empty — reserved for future type declarations)
│   └── generated/
│       └── prisma/               # Auto-generated Prisma client (gitignored)
```

---

## 2. Database Schema

### Scan

| Field     | Type       | Constraints                          |
|-----------|------------|--------------------------------------|
| id        | String     | `@id @default(uuid())`               |
| target    | String     | GitLab username or group name        |
| type      | String     | `"user"` or `"group"`                |
| status    | String     | `@default("pending")` → `pending \| scanning \| completed \| failed` |
| summary   | Json?      | `{ total, high, medium, low }` counts |
| createdAt | DateTime   | `@default(now())`                    |
| updatedAt | DateTime   | `@updatedAt`                         |
| projects  | Project[]  | One-to-many relation                 |

### Project

| Field         | Type      | Constraints                          |
|---------------|-----------|--------------------------------------|
| id            | String    | `@id @default(uuid())`               |
| gitlabId      | Int       | GitLab's numeric project ID          |
| name          | String    | Repository name                      |
| webUrl        | String    | Full GitLab URL                      |
| defaultBranch | String?   | Nullable (empty repos have none)     |
| scanId        | String    | FK → Scan.id                         |
| scan          | Scan      | `onDelete: Cascade`                  |
| issues        | Issue[]   | One-to-many relation                 |
| createdAt     | DateTime  | `@default(now())`                    |

### Issue

| Field     | Type     | Constraints                          |
|-----------|----------|--------------------------------------|
| id        | String   | `@id @default(uuid())`               |
| category  | String   | `"Sensitive Files"` \| `"Exposed Secrets"` \| `"Missing Metadata"` |
| severity  | String   | `"High"` \| `"Medium"` \| `"Low"`    |
| detail    | String   | Human-readable description           |
| filePath  | String?  | Path within the repo (null for metadata issues) |
| projectId | String   | FK → Project.id                      |
| project   | Project  | `onDelete: Cascade`                  |
| createdAt | DateTime | `@default(now())`                    |

**Cascade deletes:** Deleting a Scan deletes its Projects. Deleting a Project deletes its Issues.

---

## 3. API Endpoints

Base URL: `http://localhost:8000/api/v1`

### POST /scans — Start a new scan

**Request body:**
```json
{
  "target": "fdroid",
  "type": "group"
}
```
- `target` (string, required, min 1 char, trimmed)
- `type` (enum: `"user"` | `"group"`)

**Success response (201):**
```json
{
  "success": true,
  "statusCode": 201,
  "message": "Scan started",
  "data": {
    "id": "37190f0d-f3bc-48ef-88e6-4d2edfc5ec4d",
    "status": "pending"
  }
}
```

**Validation error (400):**
```json
{
  "success": false,
  "statusCode": 400,
  "message": "Validation failed",
  "errors": [
    { "code": "too_small", "minimum": 1, "path": ["target"], "message": "Target is required" },
    { "code": "invalid_value", "values": ["user", "group"], "path": ["type"], "message": "Invalid option: expected one of \"user\"|\"group\"" }
  ]
}
```

**Postman:**
| Setting       | Value                                       |
|---------------|---------------------------------------------|
| Method        | `POST`                                      |
| URL           | `http://localhost:8000/api/v1/scans`         |
| Body tab      | `raw` → `JSON`                              |
| Body content  | `{"target": "fdroid", "type": "group"}`      |

Copy the `data.id` from the response — you'll need it to poll status and fetch the report.

---

### GET /scans — List all scans

**Success response (200):**
```json
{
  "success": true,
  "statusCode": 200,
  "message": "Scans fetched",
  "data": [
    {
      "id": "37190f0d-f3bc-48ef-88e6-4d2edfc5ec4d",
      "target": "fdroid",
      "type": "group",
      "status": "completed",
      "summary": { "total": 15, "high": 5, "medium": 3, "low": 7 },
      "createdAt": "2026-04-28T06:23:26.092Z",
      "updatedAt": "2026-04-28T06:25:00.000Z"
    }
  ]
}
```

**Postman:**
| Setting | Value                                      |
|---------|--------------------------------------------|
| Method  | `GET`                                      |
| URL     | `http://localhost:8000/api/v1/scans`        |

---

### GET /scans/:id — Get scan with projects and issues

**Success response (200):**
```json
{
  "success": true,
  "statusCode": 200,
  "message": "Scan fetched",
  "data": {
    "id": "37190f0d-...",
    "target": "fdroid",
    "type": "group",
    "status": "completed",
    "summary": { "total": 5, "high": 2, "medium": 1, "low": 2 },
    "createdAt": "...",
    "updatedAt": "...",
    "projects": [
      {
        "id": "...",
        "gitlabId": 12345,
        "name": "my-repo",
        "webUrl": "https://gitlab.com/fdroid/my-repo",
        "defaultBranch": "main",
        "scanId": "37190f0d-...",
        "createdAt": "...",
        "issues": [
          {
            "id": "...",
            "category": "Sensitive Files",
            "severity": "High",
            "detail": "Sensitive file detected: .env",
            "filePath": ".env",
            "projectId": "...",
            "createdAt": "..."
          }
        ]
      }
    ]
  }
}
```

**Not found (404):**
```json
{
  "success": false,
  "statusCode": 404,
  "message": "Scan not found",
  "errors": []
}
```

**Postman:**
| Setting | Value                                                              |
|---------|--------------------------------------------------------------------|
| Method  | `GET`                                                              |
| URL     | `http://localhost:8000/api/v1/scans/<scan-id>`                     |

Replace `<scan-id>` with the UUID returned from `POST /scans`. Keep polling this endpoint until `status` changes from `"scanning"` to `"completed"` or `"failed"`.

---

### GET /scans/:id/report — Flat report of all issues

**Success response (200):**
```json
{
  "success": true,
  "statusCode": 200,
  "message": "Scan report generated",
  "data": [
    {
      "projectName": "my-repo",
      "projectUrl": "https://gitlab.com/fdroid/my-repo",
      "issue": "Sensitive file detected: .env",
      "severity": "High",
      "category": "Sensitive Files",
      "filePath": ".env"
    },
    {
      "projectName": "my-repo",
      "projectUrl": "https://gitlab.com/fdroid/my-repo",
      "issue": "Missing LICENSE",
      "severity": "Low",
      "category": "Missing Metadata",
      "filePath": null
    }
  ]
}
```

**Postman:**
| Setting | Value                                                              |
|---------|--------------------------------------------------------------------|
| Method  | `GET`                                                              |
| URL     | `http://localhost:8000/api/v1/scans/<scan-id>/report`              |

Replace `<scan-id>` with the UUID. Best called after scan status is `"completed"`.

---

## 4. Scanner Logic

### Check 1: Sensitive Files — `checkSensitiveFiles()`

Scans **all files** in the repo tree. Checks if any filename matches (case-insensitive):

```
.env, .env.local, .env.production, .pem, id_rsa, id_dsa,
config.json, secrets.yml, secrets.yaml, credentials.json,
.htpasswd, .npmrc, .dockercfg
```

- **Category:** `"Sensitive Files"`
- **Severity:** `High`
- **Detail:** `"Sensitive file detected: {filename}"`
- **Files scanned:** All blobs in the recursive tree

---

### Check 2: Exposed Secrets — `checkExposedSecrets()`

Filters files to text extensions only, takes the **first 10 files**, fetches their content, and runs regex patterns:

**Text extensions scanned:**
```
.js, .ts, .py, .json, .yml, .yaml, .env, .conf, .cfg,
.sh, .txt, .xml, .properties, .tf, .toml, .rb, .go, .java, .php
```

**Regex patterns:**

| Pattern Name                           | Regex                                                                 |
|----------------------------------------|-----------------------------------------------------------------------|
| AWS Access Key                         | `/AKIA[0-9A-Z]{16}/`                                                 |
| Generic API Key/Secret/Token/Password  | `/(?:api_key\|apikey\|secret\|token\|password\|passwd)\s*[=:]\s*['"]?([^\s'"]{8,})['"]?/gi` |
| Private Key                            | `/-----BEGIN\s+(RSA\|DSA\|EC\|OPENSSH)\s+PRIVATE\s+KEY-----/`         |
| GitHub Token                           | `/gh[pousr]_[A-Za-z0-9_]{36,}/`                                      |
| GitLab Token                           | `/glpat-[A-Za-z0-9\-_]{20,}/`                                        |
| Slack Token                            | `/xox[baprs]-[A-Za-z0-9\-]{10,}/`                                    |
| Database URL                           | `/(?:mongodb\|postgres\|mysql\|redis):\/\/[^\s'"]+/gi`                |

- **Category:** `"Exposed Secrets"`
- **Severity:** `Medium`
- **Detail:** `"{patternName} detected"`
- **Files scanned:** First 10 text files per repo

---

### Check 3: Missing Metadata — `checkMissingMetadata()`

Checks **root-level files** (no `/` in path) for the presence of `README.md` and `LICENSE` (case-insensitive).

- **Category:** `"Missing Metadata"`
- **Severity:** `Low`
- **Detail:** `"Missing README.md"` or `"Missing LICENSE"`
- **Files scanned:** Root-level blobs only

---

## 5. Async Scan Flow

```
Client                          Server                          Background
  │                               │                               │
  ├── POST /api/v1/scans ────────►│                               │
  │                               ├── Create Scan (status: pending)│
  │                               ├── Fire scanTarget() ──────────►│
  │◄── 201 { id, status } ───────┤   (not awaited)                │
  │                               │                               ├── Update status → "scanning"
  │                               │                               ├── Fetch projects from GitLab
  │                               │                               ├── For each project:
  │                               │                               │   ├── Fetch repo tree
  │── GET /api/v1/scans/:id ─────►│                               │   ├── checkSensitiveFiles()
  │◄── { status: "scanning" } ───┤                               │   ├── checkExposedSecrets()
  │                               │                               │   └── checkMissingMetadata()
  │                               │                               ├── Save all projects + issues
  │                               │                               │   (single DB transaction)
  │                               │                               ├── Update status → "completed"
  │── GET /api/v1/scans/:id ─────►│                               │   with summary JSON
  │◄── { status: "completed" } ──┤                               │
  │                               │                               │ (on error)
  │                               │                               ├── Update status → "failed"
  │                               │                               └── Log error
```

**Status transitions:**
1. `pending` — Scan record created, background function dispatched
2. `scanning` — Background function started, fetching projects and scanning
3. `completed` — All projects scanned, results saved with summary `{ total, high, medium, low }`
4. `failed` — An error occurred during scanning, logged via pino

The scan function is called with **fire-and-forget** — `scanTarget(scan.id, target, type)` is invoked without `await` in the controller. No job queue needed.

---

## 6. How to Run

### Prerequisites
- Node.js 18+
- PostgreSQL running locally (or via Docker)

### 1. Clone and install
```bash
git clone https://github.com/abhishekraut01/GitLab_repo_scanner.git
cd GitLab_repo_scanner
npm install
```

### 2. Set up environment variables
Create a `.env` file in the root:
```env
DATABASE_URL=postgresql://username:password@localhost:5432/dbname
PORT=8000
```

### 3. Start PostgreSQL (Docker option)
```bash
docker run --name gitlab-scanner-db \
  -e POSTGRES_USER=username \
  -e POSTGRES_PASSWORD=password \
  -e POSTGRES_DB=dbname \
  -p 5432:5432 \
  -d postgres:16
```

### 4. Run Prisma migration
```bash
npx prisma migrate dev --name init
```
This creates the database tables and generates the Prisma client into `src/generated/prisma/`.

### 5. Start the dev server
```bash
npm run dev
```
Server starts at `http://localhost:8000`.

### 6. Test with Postman

1. **Start a scan** — `POST http://localhost:8000/api/v1/scans`
   - Body tab → `raw` → `JSON`
   - Body: `{"target": "fdroid", "type": "group"}`
   - Copy the `data.id` from the 201 response

2. **Poll for status** — `GET http://localhost:8000/api/v1/scans/<scan-id>`
   - Replace `<scan-id>` with the UUID from step 1
   - Repeat until `status` is `"completed"` or `"failed"`

3. **Get flat report** — `GET http://localhost:8000/api/v1/scans/<scan-id>/report`
   - Shows all issues across all projects in a flat array

---

## 7. Dependencies

### Runtime

| Package              | Purpose                                          |
|----------------------|--------------------------------------------------|
| `express` ^5.2.1     | HTTP server framework                            |
| `@prisma/client` ^7.8.0 | Auto-generated database client                |
| `@prisma/adapter-pg` ^7.8.0 | PostgreSQL driver adapter for Prisma       |
| `dotenv` ^17.4.2     | Load `.env` variables into `process.env`         |
| `pino` ^10.3.1       | Structured JSON logger                           |
| `zod` ^4.3.6         | Runtime schema validation for request bodies     |

### Dev

| Package              | Purpose                                          |
|----------------------|--------------------------------------------------|
| `typescript` ^6.0.3  | TypeScript compiler                              |
| `@types/express` ^5.0.6 | Type definitions for Express 5                |
| `@types/node` ^25.6.0 | Type definitions for Node.js                    |
| `prisma` ^7.8.0      | Prisma CLI for migrations and client generation  |
| `pino-pretty` ^13.1.3 | Pretty-print pino logs in development           |

---

## 8. Code Patterns Used

- **AsyncHandler** — Default-exported wrapper (`asyncHandler.ts`) that wraps every controller in `Promise.resolve().catch(next)` to forward errors to Express error handler.

- **AppError** — Custom error class (`appError.ts`) extending `Error` with `statusCode`, `success`, `errors[]`, and `isOperational` flag. Thrown to trigger specific HTTP error responses.

- **ApiResponse** — Response class (`apiResponse.ts`) with `success`, `statusCode`, `message`, and optional `data`. Used in every `res.json()` call for consistent response shape.

- **Zod Validation** — `safeParse()` on request body → on failure, throw `AppError(400)` with `result.error.issues`. No middleware — validation happens inline in the controller.

- **Global Error Handler** — Catches `AppError` (returns structured error), `ZodError` (returns 400 with issues), and unknown errors (returns 500, logs with pino).

- **Functional Style** — Controllers: `export const handleX = asyncHandler(async (req, res) => { ... })`. Services: `export async function doX() { ... }`. No classes for business logic.

- **Named Exports** — Controllers and services use named exports. Routers use default export.

- **ESM** — `"type": "module"` in package.json. All imports use `.js` extension. `import type` for type-only imports (`verbatimModuleSyntax`).

- **Fire-and-Forget Async** — `scanTarget()` is called without `await` in the controller. It runs in the background, updates DB status, and catches its own errors internally.
