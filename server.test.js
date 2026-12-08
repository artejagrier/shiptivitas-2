import request from 'supertest';
import { app, db } from './server.js';

// jest.setup.js sets DB_PATH=:memory: and NODE_ENV=test before this file loads,
// so server.js opens an in-memory database rather than clients.db.

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS clients (
    id          INTEGER PRIMARY KEY,
    name        TEXT NOT NULL,
    description TEXT,
    status      TEXT,
    priority    INTEGER
  )
`;

const SEED_DATA = `
  INSERT INTO clients VALUES(1,'Stark, White and Abbott','Cloned Optimal Architecture','in-progress',1);
  INSERT INTO clients VALUES(2,'Wiza LLC','Exclusive Bandwidth-Monitored Implementation','complete',1);
  INSERT INTO clients VALUES(3,'Nolan LLC','Vision-Oriented 4Thgeneration Graphicaluserinterface','backlog',1);
  INSERT INTO clients VALUES(4,'Thompson PLC','Streamlined Regional Knowledgeuser','in-progress',2);
  INSERT INTO clients VALUES(5,'Walker-Williamson','Team-Oriented 6Thgeneration Matrix','in-progress',3);
  INSERT INTO clients VALUES(6,'Boehm and Sons','Automated Systematic Paradigm','backlog',2);
  INSERT INTO clients VALUES(7,'Runolfsson, Hegmann and Block','Integrated Transitional Strategy','backlog',3);
  INSERT INTO clients VALUES(8,'Schumm-Labadie','Operative Heuristic Challenge','backlog',4);
  INSERT INTO clients VALUES(9,'Kohler Group','Re-Contextualized Multi-Tasking Attitude','backlog',5);
  INSERT INTO clients VALUES(10,'Romaguera Inc','Managed Foreground Toolset','backlog',6);
  INSERT INTO clients VALUES(11,'Reilly-King','Future-Proofed Interactive Toolset','complete',2);
  INSERT INTO clients VALUES(12,'Emard, Champlin and Runolfsdottir','Devolved Needs-Based Capability','backlog',7);
  INSERT INTO clients VALUES(13,'Fritsch, Cronin and Wolff','Open-Source 3Rdgeneration Website','complete',3);
  INSERT INTO clients VALUES(14,'Borer LLC','Profit-Focused Incremental Orchestration','backlog',8);
  INSERT INTO clients VALUES(15,'Emmerich-Ankunding','User-Centric Stable Extranet','in-progress',4);
  INSERT INTO clients VALUES(16,'Willms-Abbott','Progressive Bandwidth-Monitored Access','in-progress',5);
  INSERT INTO clients VALUES(17,'Brekke PLC','Intuitive User-Facing Customerloyalty','complete',4);
  INSERT INTO clients VALUES(18,'Bins, Toy and Klocko','Integrated Assymetric Software','backlog',9);
  INSERT INTO clients VALUES(19,'Hodkiewicz-Hayes','Programmable Systematic Securedline','backlog',10);
  INSERT INTO clients VALUES(20,'Murphy, Lang and Ferry','Organized Explicit Access','backlog',11)
`;

function seedDatabase() {
  db.exec('DELETE FROM clients');
  db.exec(SEED_DATA);
}

function getClientById(id) {
  return db.prepare('select * from clients where id = ?').get(id);
}

function getClientsByStatus(status) {
  return db.prepare('select * from clients where status = ? order by priority').all(status);
}

beforeAll(() => {
  db.exec(SCHEMA);
});

beforeEach(() => {
  seedDatabase();
});

// ─── GET /api/v1/clients ──────────────────────────────────────────────────────

describe('GET /api/v1/clients', () => {
  test('returns all 20 clients', async () => {
    const res = await request(app).get('/api/v1/clients');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(20);
  });

  test('returns clients in deterministic priority order per status', async () => {
    const res = await request(app).get('/api/v1/clients');
    expect(res.status).toBe(200);
    const backlogClients = res.body.filter(c => c.status === 'backlog');
    for (let i = 1; i < backlogClients.length; i++) {
      expect(backlogClients[i].priority).toBeGreaterThan(backlogClients[i - 1].priority);
    }
  });

  test('filters by status=backlog', async () => {
    const res = await request(app).get('/api/v1/clients?status=backlog');
    expect(res.status).toBe(200);
    expect(res.body.every(c => c.status === 'backlog')).toBe(true);
    expect(res.body).toHaveLength(11);
  });

  test('filters by status=in-progress', async () => {
    const res = await request(app).get('/api/v1/clients?status=in-progress');
    expect(res.status).toBe(200);
    expect(res.body.every(c => c.status === 'in-progress')).toBe(true);
    expect(res.body).toHaveLength(5);
  });

  test('filters by status=complete', async () => {
    const res = await request(app).get('/api/v1/clients?status=complete');
    expect(res.status).toBe(200);
    expect(res.body.every(c => c.status === 'complete')).toBe(true);
    expect(res.body).toHaveLength(4);
  });

  test('rejects invalid status filter with 400', async () => {
    const res = await request(app).get('/api/v1/clients?status=invalid');
    expect(res.status).toBe(400);
  });
});

// ─── GET /api/v1/clients/:id ─────────────────────────────────────────────────

describe('GET /api/v1/clients/:id', () => {
  test('returns a single client by id', async () => {
    const res = await request(app).get('/api/v1/clients/1');
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(1);
    expect(res.body.name).toBe('Stark, White and Abbott');
  });

  test('rejects non-numeric id with 400', async () => {
    const res = await request(app).get('/api/v1/clients/abc');
    expect(res.status).toBe(400);
  });

  test('rejects non-existent id with 400', async () => {
    const res = await request(app).get('/api/v1/clients/999');
    expect(res.status).toBe(400);
  });
});

// ─── PUT /api/v1/clients/:id — no-op ─────────────────────────────────────────

describe('PUT /api/v1/clients/:id — no-op', () => {
  test('returns clients unchanged when body is empty', async () => {
    const res = await request(app).put('/api/v1/clients/1').send({});
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(20);
    const client1 = res.body.find(c => c.id === 1);
    expect(client1.status).toBe('in-progress');
    expect(client1.priority).toBe(1);
  });

  test('no-op when status matches current and no priority provided', async () => {
    const res = await request(app).put('/api/v1/clients/1').send({ status: 'in-progress' });
    expect(res.status).toBe(200);
    const client1 = res.body.find(c => c.id === 1);
    expect(client1.status).toBe('in-progress');
    expect(client1.priority).toBe(1);
  });
});

// ─── PUT /api/v1/clients/:id — cross-column moves ────────────────────────────

describe('PUT /api/v1/clients/:id — cross-column moves', () => {
  test('AC-01: moves client to end of complete when no priority given', async () => {
    // Client 3 is in backlog, priority 1; complete has 4 cards
    const res = await request(app).put('/api/v1/clients/3').send({ status: 'complete' });
    expect(res.status).toBe(200);
    expect(getClientById(3).status).toBe('complete');
    expect(getClientById(3).priority).toBe(5);
  });

  test('AC-01: inserts at specified priority in destination column', async () => {
    // Client 3 (backlog, p1) → in-progress at priority 2
    const res = await request(app).put('/api/v1/clients/3').send({ status: 'in-progress', priority: 2 });
    expect(res.status).toBe(200);
    expect(getClientById(3).status).toBe('in-progress');
    expect(getClientById(3).priority).toBe(2);
    // Original in-progress p2 (client 4) shifts to p3
    expect(getClientById(4).priority).toBe(3);
  });

  test('source column priorities compact after removal', async () => {
    await request(app).put('/api/v1/clients/3').send({ status: 'in-progress' });
    const backlogPriorities = getClientsByStatus('backlog').map(c => c.priority);
    expect(backlogPriorities).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  test('AC-01: moves card backwards (complete → backlog)', async () => {
    const res = await request(app).put('/api/v1/clients/2').send({ status: 'backlog', priority: 1 });
    expect(res.status).toBe(200);
    expect(getClientById(2).status).toBe('backlog');
    expect(getClientById(2).priority).toBe(1);
    // Original backlog p1 (client 3) shifts to p2
    expect(getClientById(3).priority).toBe(2);
  });

  test('AC-01: moves card to an empty swimlane', async () => {
    // Clear the complete lane first
    await request(app).put('/api/v1/clients/2').send({ status: 'in-progress' });
    await request(app).put('/api/v1/clients/11').send({ status: 'in-progress' });
    await request(app).put('/api/v1/clients/13').send({ status: 'in-progress' });
    await request(app).put('/api/v1/clients/17').send({ status: 'in-progress' });

    const res = await request(app).put('/api/v1/clients/1').send({ status: 'complete' });
    expect(res.status).toBe(200);
    expect(getClientById(1).status).toBe('complete');
    expect(getClientById(1).priority).toBe(1);
  });

  test('clamps priority to max+1 when priority exceeds destination size', async () => {
    // complete has 4 cards; requesting priority 100 should clamp to 5
    await request(app).put('/api/v1/clients/3').send({ status: 'complete', priority: 100 });
    expect(getClientById(3).priority).toBe(5);
  });

  test('all 20 original clients remain after cross-column move', async () => {
    await request(app).put('/api/v1/clients/3').send({ status: 'in-progress' });
    expect(db.prepare('select count(*) as cnt from clients').get().cnt).toBe(20);
  });

  test('no duplicate priorities within destination column after move', async () => {
    await request(app).put('/api/v1/clients/3').send({ status: 'in-progress', priority: 2 });
    const priorities = getClientsByStatus('in-progress').map(c => c.priority);
    expect(new Set(priorities).size).toBe(priorities.length);
  });
});

// ─── PUT /api/v1/clients/:id — same-column reorder ───────────────────────────

describe('PUT /api/v1/clients/:id — same-column reorder', () => {
  test('AC-02: reorders within backlog (priority-6 to priority-2)', async () => {
    // Client 10 is backlog, priority 6
    await request(app).put('/api/v1/clients/10').send({ priority: 2 });
    expect(getClientById(10).priority).toBe(2);
    // Client 6 (was p2) shifts to p3
    expect(getClientById(6).priority).toBe(3);
    // Client 9 (was p5) shifts to p6
    expect(getClientById(9).priority).toBe(6);
  });

  test('AC-02: reorders within in-progress (priority-1 to priority-3)', async () => {
    // Client 1 is in-progress, priority 1
    await request(app).put('/api/v1/clients/1').send({ priority: 3 });
    expect(getClientById(1).priority).toBe(3);
    // Client 4 (was p2) shifts to p1
    expect(getClientById(4).priority).toBe(1);
    // Client 5 (was p3) shifts to p2
    expect(getClientById(5).priority).toBe(2);
  });

  test('AC-02: no-op when moving to same position', async () => {
    await request(app).put('/api/v1/clients/1').send({ priority: 1 });
    expect(getClientById(1).priority).toBe(1);
  });

  test('no duplicate priorities after reorder', async () => {
    await request(app).put('/api/v1/clients/10').send({ priority: 2 });
    const priorities = getClientsByStatus('backlog').map(c => c.priority);
    expect(new Set(priorities).size).toBe(priorities.length);
  });

  test('unaffected columns are unchanged after same-column reorder', async () => {
    await request(app).put('/api/v1/clients/1').send({ priority: 3 });
    const backlogPriorities = getClientsByStatus('backlog').map(c => c.priority);
    expect(backlogPriorities).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });
});

// ─── PUT /api/v1/clients/:id — validation ────────────────────────────────────

describe('PUT /api/v1/clients/:id — validation', () => {
  test('rejects non-numeric id with 400', async () => {
    const res = await request(app).put('/api/v1/clients/abc').send({ status: 'backlog' });
    expect(res.status).toBe(400);
  });

  test('rejects non-existent id with 400', async () => {
    const res = await request(app).put('/api/v1/clients/999').send({ status: 'backlog' });
    expect(res.status).toBe(400);
  });

  test('rejects invalid status value with 400', async () => {
    const res = await request(app).put('/api/v1/clients/1').send({ status: 'done' });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('Invalid status');
  });

  test('rejects non-numeric priority with 400', async () => {
    const res = await request(app).put('/api/v1/clients/1').send({ priority: 'high' });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain('Invalid priority');
  });

  test('rejects zero priority with 400', async () => {
    const res = await request(app).put('/api/v1/clients/1').send({ priority: 0 });
    expect(res.status).toBe(400);
  });
});

// ─── Data integrity after repeated operations ─────────────────────────────────

describe('data integrity — repeated operations', () => {
  test('AC-03: repeated moves preserve exactly 20 clients with no duplicates', async () => {
    for (let i = 0; i < 5; i++) {
      await request(app).put('/api/v1/clients/1').send({ status: 'backlog', priority: 1 });
      await request(app).put('/api/v1/clients/1').send({ status: 'in-progress', priority: 1 });
      await request(app).put('/api/v1/clients/1').send({ status: 'complete', priority: 1 });
    }
    const all = db.prepare('select * from clients').all();
    expect(all).toHaveLength(20);
    expect(new Set(all.map(c => c.id)).size).toBe(20);
  });

  test('priorities within each status are always contiguous from 1', async () => {
    await request(app).put('/api/v1/clients/3').send({ status: 'in-progress', priority: 2 });
    await request(app).put('/api/v1/clients/6').send({ status: 'complete', priority: 1 });
    await request(app).put('/api/v1/clients/1').send({ status: 'backlog', priority: 3 });

    for (const status of ['backlog', 'in-progress', 'complete']) {
      const clients = getClientsByStatus(status);
      const expected = clients.map((_, i) => i + 1);
      expect(clients.map(c => c.priority)).toEqual(expected);
    }
  });
});
