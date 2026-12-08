import express from 'express';
import Database from 'better-sqlite3';

const app = express();

app.use(express.json());

// Allow the React frontend (port 3000) to call this API
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    return res.status(200).send();
  }
  next();
});

app.get('/', (req, res) => {
  return res.status(200).send({'message': 'SHIPTIVITY API. Read documentation to see API docs'});
});

// We are keeping one connection alive for the rest of the life application for simplicity
const db = new Database(process.env.DB_PATH || './clients.db');

// Don't forget to close connection when server gets terminated
const closeDb = () => db.close();
process.on('SIGTERM', closeDb);
process.on('SIGINT', closeDb);

/**
 * Validate id input
 * @param {any} id
 */
const validateId = (id) => {
  if (Number.isNaN(id)) {
    return {
      valid: false,
      messageObj: {
      'message': 'Invalid id provided.',
      'long_message': 'Id can only be integer.',
      },
    };
  }
  const client = db.prepare('select * from clients where id = ? limit 1').get(id);
  if (!client) {
    return {
      valid: false,
      messageObj: {
      'message': 'Invalid id provided.',
      'long_message': 'Cannot find client with that id.',
      },
    };
  }
  return {
    valid: true,
  };
}

/**
 * Validate priority input
 * @param {any} priority
 */
const validatePriority = (priority) => {
  if (Number.isNaN(priority) || !Number.isInteger(priority) || priority < 1) {
    return {
      valid: false,
      messageObj: {
      'message': 'Invalid priority provided.',
      'long_message': 'Priority can only be positive integer.',
      },
    };
  }
  return {
    valid: true,
  }
}

const VALID_STATUSES = ['backlog', 'in-progress', 'complete'];

/**
 * Get all of the clients. Optional filter 'status'
 * GET /api/v1/clients?status={status} - list all clients, optional parameter status: 'backlog' | 'in-progress' | 'complete'
 */
app.get('/api/v1/clients', (req, res) => {
  const status = req.query.status;
  if (status) {
    // status can only be either 'backlog' | 'in-progress' | 'complete'
    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).send({
        'message': 'Invalid status provided.',
        'long_message': 'Status can only be one of the following: [backlog | in-progress | complete].',
      });
    }
    const clients = db.prepare('select * from clients where status = ? order by priority').all(status);
    return res.status(200).send(clients);
  }
  const clients = db.prepare('select * from clients order by status, priority').all();
  return res.status(200).send(clients);
});

/**
 * Get a client based on the id provided.
 * GET /api/v1/clients/{client_id} - get client by id
 */
app.get('/api/v1/clients/:id', (req, res) => {
  const id = parseInt(req.params.id , 10);
  const { valid, messageObj } = validateId(id);
  if (!valid) {
    return res.status(400).send(messageObj);
  }
  return res.status(200).send(db.prepare('select * from clients where id = ?').get(id));
});

/**
 * Update client information based on the parameters provided.
 * When status is provided, the client status will be changed
 * When priority is provided, the client priority will be changed with the rest of the clients accordingly
 * Note that priority = 1 means it has the highest priority (should be on top of the swimlane).
 * No client on the same status should not have the same priority.
 * This API should return list of clients on success
 *
 * PUT /api/v1/clients/{client_id} - change the status of a client
 *    Data:
 *      status (optional): 'backlog' | 'in-progress' | 'complete',
 *      priority (optional): integer,
 *
 */
app.put('/api/v1/clients/:id', (req, res) => {
  const id = parseInt(req.params.id , 10);
  const { valid, messageObj } = validateId(id);
  if (!valid) {
    return res.status(400).send(messageObj);
  }

  let { status, priority } = req.body;
  let clients = db.prepare('select * from clients').all();
  const client = clients.find(client => client.id === id);

  /* ---------- Update code below ----------*/

  // Validate status if provided
  if (status !== undefined) {
    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).send({
        'message': 'Invalid status provided.',
        'long_message': 'Status can only be one of the following: [backlog | in-progress | complete].',
      });
    }
  }

  // Validate and coerce priority if provided
  if (priority !== undefined) {
    priority = parseInt(priority, 10);
    const { valid: priorityValid, messageObj: priorityMsg } = validatePriority(priority);
    if (!priorityValid) {
      return res.status(400).send(priorityMsg);
    }
  }

  // Nothing to change
  if (status === undefined && priority === undefined) {
    return res.status(200).send(clients);
  }

  const sourceStatus = client.status;
  const targetStatus = status !== undefined ? status : sourceStatus;

  const updatePositions = db.transaction(() => {
    if (targetStatus !== sourceStatus) {
      // Cross-column move: remove from source, insert into destination

      // Close the gap left behind in the source column
      db.prepare(
        'update clients set priority = priority - 1 where status = ? and priority > ?'
      ).run(sourceStatus, client.priority);

      // Determine the target column size (excluding the card being moved)
      const targetCount = db.prepare(
        'select count(*) as cnt from clients where status = ?'
      ).get(targetStatus).cnt;

      // Clamp priority to [1, targetCount + 1] (append to end when not specified)
      const newPriority = priority !== undefined
        ? Math.max(1, Math.min(priority, targetCount + 1))
        : targetCount + 1;

      // Make room at the insertion point in the destination column
      db.prepare(
        'update clients set priority = priority + 1 where status = ? and priority >= ?'
      ).run(targetStatus, newPriority);

      // Move the card
      db.prepare(
        'update clients set status = ?, priority = ? where id = ?'
      ).run(targetStatus, newPriority, id);

    } else {
      // Same-column reorder — only meaningful when priority is provided
      if (priority === undefined) return;

      const laneCount = db.prepare(
        'select count(*) as cnt from clients where status = ?'
      ).get(sourceStatus).cnt;

      const currentPriority = client.priority;
      const newPriority = Math.max(1, Math.min(priority, laneCount));

      if (currentPriority === newPriority) return;

      if (newPriority < currentPriority) {
        // Card moving up: shift cards between newPriority and currentPriority down by one
        db.prepare(
          'update clients set priority = priority + 1 where status = ? and priority >= ? and priority < ?'
        ).run(sourceStatus, newPriority, currentPriority);
      } else {
        // Card moving down: shift cards between currentPriority and newPriority up by one
        db.prepare(
          'update clients set priority = priority - 1 where status = ? and priority > ? and priority <= ?'
        ).run(sourceStatus, currentPriority, newPriority);
      }

      db.prepare('update clients set priority = ? where id = ?').run(newPriority, id);
    }
  });

  updatePositions();

  clients = db.prepare('select * from clients order by status, priority').all();
  return res.status(200).send(clients);
});

export { app, db };

if (process.env.NODE_ENV !== 'test') {
  app.listen(3001);
  console.log('app running on port ', 3001);
}
