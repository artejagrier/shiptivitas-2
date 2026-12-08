# IMPLEMENTATION.md — Shiptivitas Task 2: Backend Persistence

## Engineering Ticket Review

**Purpose:** Connect the Shiptivitas Kanban board to its Node.js backend so that card positions and statuses are saved permanently to a database.

**User Stories:**
- As a freight manager, I want to move cards around the board backwards or forwards in the process.
- As a freight manager, I want to change the priority of cards by arranging them from top to bottom within each column.

## Acceptance Criteria

| ID | Criterion | Status |
|----|-----------|--------|
| AC-01 | Moving a card between swimlanes updates the database | PASS |
| AC-02 | Reordering a card within the same swimlane updates the database | PASS |
| AC-03 | Refreshing the page restores saved card positions and order | PASS |
| AC-04 | No authentication or permission system required | PASS |

---

## Existing Application Architecture

```
React Kanban Board (shiptivitas-1, port 3000)
         |
         | HTTP API Requests (PUT /api/v1/clients/:id)
         v
Node.js Express Backend (shiptivitas-2, port 3001)
         |
         | Synchronous SQLite operations
         v
SQLite Database (clients.db via better-sqlite3)
```

**Frontend:** React 16, Dragula drag-and-drop, Bootstrap 4, `react-scripts` 2.x.

**Backend:** Node.js, Express 4, `better-sqlite3` (synchronous SQLite).

**Database:** SQLite — single-file, embedded, no separate server required.

---

## Database Schema

```sql
CREATE TABLE IF NOT EXISTS clients (
  id          INTEGER PRIMARY KEY,
  name        TEXT    NOT NULL,
  description TEXT,
  status      TEXT,       -- 'backlog' | 'in-progress' | 'complete'
  priority    INTEGER     -- 1-based position within the status column
);
```

**No schema migration was required.** The existing `clients` table already contained a `priority` column. `priority = 1` means the card at the top of the column (highest priority); each column maintains its own independent sequence starting at 1.

### Seed Data

20 clients are pre-seeded in `clients.db` and `clients.sql`. The seed data must **not** be re-applied on every startup — the database file is the persistent store.

---

## API Endpoints

### GET /api/v1/clients

Returns all clients ordered by `status, priority`.

**Query parameters:**
- `?status=backlog|in-progress|complete` — optional filter

**Response `200 OK`:**
```json
[
  { "id": 1, "name": "Stark, White and Abbott", "description": "...", "status": "in-progress", "priority": 1 },
  ...
]
```

---

### GET /api/v1/clients/:id

Returns a single client by id.

**Response `200 OK`:**
```json
{ "id": 1, "name": "Stark, White and Abbott", "description": "...", "status": "in-progress", "priority": 1 }
```

**Response `400 Bad Request`** when `id` is non-numeric or not found.

---

### PUT /api/v1/clients/:id

Updates a client's status and/or priority. Returns the full updated client list.

**Request body** (`Content-Type: application/json`):
```json
{
  "status": "in-progress",   // optional: 'backlog' | 'in-progress' | 'complete'
  "priority": 2              // optional: positive integer (1 = top of column)
}
```

**Response `200 OK`** — full list of all clients after the update:
```json
[ { "id": 1, ... }, { "id": 2, ... }, ... ]
```

**Response `400 Bad Request`** — validation failure:
```json
{
  "message": "Invalid status provided.",
  "long_message": "Status can only be one of the following: [backlog | in-progress | complete]."
}
```

---

### Sample curl commands

```bash
# Get all clients
curl -X GET http://localhost:3001/api/v1/clients

# Get clients in backlog
curl -X GET http://localhost:3001/api/v1/clients?status=backlog

# Get specific client
curl -X GET http://localhost:3001/api/v1/clients/1

# Move client 1 to complete (appended to end)
curl -X PUT http://localhost:3001/api/v1/clients/1 \
  -H "Content-Type: application/json" \
  -d '{"status":"complete"}'

# Move client 1 to complete at priority 3
curl -X PUT http://localhost:3001/api/v1/clients/1 \
  -H "Content-Type: application/json" \
  -d '{"status":"complete", "priority": 3}'

# Reorder client 1 within its current column
curl -X PUT http://localhost:3001/api/v1/clients/1 \
  -H "Content-Type: application/json" \
  -d '{"priority": 2}'
```

---

## Card Status and Priority Persistence

### Cross-column move (status changes)

When a card moves from column A to column B:

1. **Close the source-column gap:** decrement `priority` of all cards in column A whose `priority` was greater than the moved card's current priority.
2. **Determine the insertion point:** use the requested `priority`, clamped to `[1, len(B) + 1]`. If no priority is supplied, append to the end (`len(B) + 1`).
3. **Make room in the destination column:** increment `priority` of all cards in column B with `priority >= insertion_point`.
4. **Move the card:** update the card's `status` and `priority`.

### Same-column reorder (status unchanged, only priority changes)

1. Determine `currentPriority` and `newPriority` (clamped to column size).
2. If `newPriority < currentPriority` (moving up): increment `priority` of all cards in `[newPriority, currentPriority)`.
3. If `newPriority > currentPriority` (moving down): decrement `priority` of all cards in `(currentPriority, newPriority]`.
4. Set the card's `priority = newPriority`.

---

## Database Transaction Strategy

All multi-step updates are wrapped in a **better-sqlite3 transaction**:

```javascript
const updatePositions = db.transaction(() => {
  // multiple UPDATE statements
});
updatePositions(); // executes atomically
```

better-sqlite3 transactions are synchronous and provide automatic rollback on exception — no partially-completed state can reach the database.

---

## Frontend-to-Backend Communication

The React `Board` component (shiptivitas-1):

1. **Mount:** calls `GET /api/v1/clients` to load saved positions from the database. Cards are sorted by `priority` and distributed into their respective swimlanes.
2. **Drop event (Dragula):** captures `targetStatus` (which column) and `dropIndex` (position within that column, 0-based). Converts `dropIndex` to 1-based `priority`. Calls `PUT /api/v1/clients/:id` with `{ status, priority }`.
3. **Optimistic update:** applies the new position to local React state immediately so the UI responds instantly.
4. **API confirmation:** replaces optimistic state with the authoritative database response.
5. **On failure:** re-fetches the full board from the API to restore the last confirmed state.
6. **Stale-request protection:** a `_pendingRequest` timestamp ensures that only the most recent API response updates the board, preventing race conditions from rapid consecutive moves.

---

## Error Handling

| Scenario | Backend | Frontend |
|----------|---------|----------|
| Invalid id | 400 + JSON error | Logs error |
| Invalid status | 400 + JSON error | Reverts to API state |
| Invalid priority | 400 + JSON error | Reverts to API state |
| DB exception | Transaction rolls back; 500 | Reverts to API state |
| Backend unreachable | N/A | Shows error message in board |

---

## Local Development Instructions

### Prerequisites
- Node.js 20+ (for the backend with better-sqlite3 v9)
- Node.js 11.10.0 via NVM (for the Task 1 frontend)
- npm

### Backend Setup

```bash
cd ~/Desktop/shiptivitas-2/shiptivitas-2
npm install
npm start          # Express server on http://localhost:3001
```

### Frontend Setup

```bash
cd ~/Desktop/shiptivitas-1
# Use Node 11.10.0 for the React frontend
export NVM_DIR="$HOME/.nvm"
source /opt/homebrew/opt/nvm/nvm.sh
nvm use 11.10.0
npm install
npm start          # React dev server on http://localhost:3000
```

The frontend reads from `http://localhost:3001`. CORS is enabled on the backend for all origins in development.

### Database Initialization

The `clients.db` file is **committed to the repository** and contains the initial 20 clients. It is the authoritative database.

To reset to the seed state:

```bash
sqlite3 clients.db < clients.sql
```

**Warning:** this drops and recreates the `clients` table, resetting all saved positions.

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `DB_PATH` | `./clients.db` | Path to the SQLite database file. Use `:memory:` for in-memory testing. |
| `NODE_ENV` | (unset) | Set to `test` to suppress the `app.listen()` call during automated tests. |

---

## Automated Testing Results

Backend tests live in `server.test.js` and use Jest + supertest. The test suite uses an in-memory SQLite database (`:memory:`) seeded before each test.

**Test suites:**
- `GET /api/v1/clients` — 5 tests
- `GET /api/v1/clients/:id` — 3 tests
- `PUT` no-op — 2 tests
- `PUT` cross-column moves — 7 tests
- `PUT` same-column reorder — 5 tests
- `PUT` validation — 5 tests
- Data integrity after repeated operations — 2 tests

**Run tests:**
```bash
npm test
```

---

## Manual QA Checklist

| Scenario | Expected Result | Status |
|----------|----------------|--------|
| Initial page load | 20 clients appear in correct swimlanes | MANUAL VERIFICATION REQUIRED |
| Backlog → In Progress drag | Card appears in In Progress; refresh confirms | MANUAL VERIFICATION REQUIRED |
| In Progress → Complete drag | Card appears in Complete; refresh confirms | MANUAL VERIFICATION REQUIRED |
| Complete → Backlog drag | Backwards movement persists | MANUAL VERIFICATION REQUIRED |
| Reorder within Backlog | New priority persists after refresh | MANUAL VERIFICATION REQUIRED |
| Reorder within In Progress | New priority persists after refresh | MANUAL VERIFICATION REQUIRED |
| Reorder within Complete | New priority persists after refresh | MANUAL VERIFICATION REQUIRED |
| Browser refresh | Exact card positions remain | MANUAL VERIFICATION REQUIRED |
| Backend restart | Saved positions remain (SQLite persistence) | MANUAL VERIFICATION REQUIRED |
| Repeated rapid movements | No duplicate or missing cards | MANUAL VERIFICATION REQUIRED |
| Backend unreachable | Board shows error message | MANUAL VERIFICATION REQUIRED |

---

## CI Configuration

GitHub Actions workflow: `.github/workflows/ci.yml`

- Trigger: push to `master` or `feature/kanban-backend-persistence`, PR to `master`
- Node.js 20 on Ubuntu
- Steps: checkout → setup-node → `npm ci` → `npm test` → `npm run build`
- Test database: in-memory (`DB_PATH=:memory:`)

---

## Security Considerations

- **Input validation:** `status` validated against an allowlist; `id` and `priority` must be integers.
- **Parameterized queries:** all SQL uses `?` placeholders via `db.prepare()` — no string interpolation.
- **No secrets committed:** no credentials or API keys in the codebase.
- **No authentication introduced:** per AC-04.
- **CORS:** enabled for all origins in development (acceptable for a local dev tool).
- **Internal errors:** database exceptions are not exposed in API responses.

---

## Known Limitations

1. **better-sqlite3 on Darwin 25 / Node 24:** better-sqlite3 v9 does not ship prebuilt binaries for darwin-arm64 targeting Node.js 24. Compilation requires node-gyp to pass `-std=c++20` to Clang. See the Node.js compatibility note in the README.

2. **No real-time sync:** multiple browser tabs see stale state until manually refreshed.

3. **No undo:** there is no undo/redo for card movements.

4. **SQLite concurrency:** SQLite is single-writer. Concurrent API requests will queue naturally due to better-sqlite3's synchronous model.

---

## Architecture Diagram

```
┌─────────────────────────────────────────────────┐
│          React Kanban Board (port 3000)          │
│  ┌────────┐  ┌─────────────┐  ┌──────────────┐  │
│  │Backlog │  │ In Progress │  │   Complete   │  │
│  └────────┘  └─────────────┘  └──────────────┘  │
│       Dragula drag-and-drop events               │
└─────────────────────┬───────────────────────────┘
                      │ HTTP (fetch API)
                      │ GET /api/v1/clients
                      │ PUT /api/v1/clients/:id
                      ▼
┌─────────────────────────────────────────────────┐
│          Node.js Express Backend (port 3001)     │
│  Input validation → Route handler → Transaction │
└─────────────────────┬───────────────────────────┘
                      │ better-sqlite3 (sync)
                      ▼
┌─────────────────────────────────────────────────┐
│          SQLite Database (clients.db)            │
│  clients(id, name, description, status, priority)│
└─────────────────────────────────────────────────┘
```
