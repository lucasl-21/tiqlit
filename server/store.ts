import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { Bill, NewItem } from '../shared/types.ts';

export const LIMITS = { people: 40, items: 150, days: 30 };

type ItemRow = { id: number; name: string; qty: number; cents: number; shared: number };

export class Store {
  private db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS bills (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        rev INTEGER NOT NULL DEFAULT 1,
        payer_id INTEGER,
        created_at INTEGER NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS people (
        id INTEGER PRIMARY KEY,
        bill_id TEXT NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
        name TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS people_bill ON people(bill_id);
      CREATE TABLE IF NOT EXISTS items (
        id INTEGER PRIMARY KEY,
        bill_id TEXT NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        qty INTEGER NOT NULL,
        cents INTEGER NOT NULL,
        shared INTEGER NOT NULL DEFAULT 0
      ) STRICT;
      CREATE INDEX IF NOT EXISTS items_bill ON items(bill_id);
      CREATE TABLE IF NOT EXISTS claims (
        item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
        person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
        weight INTEGER NOT NULL,
        PRIMARY KEY (item_id, person_id)
      ) STRICT;
    `);
  }

  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  private touch(billId: string) {
    this.db.prepare('UPDATE bills SET rev = rev + 1 WHERE id = ?').run(billId);
  }

  createBill(title: string, items: NewItem[], personName: string) {
    // El enlace es la única llave de la cuenta: 96 bits aleatorios.
    const id = randomBytes(12).toString('base64url');
    return this.tx(() => {
      this.deleteExpired();
      this.db.prepare('INSERT INTO bills (id, title, created_at) VALUES (?, ?, ?)').run(id, title, Date.now());
      const insert = this.db.prepare('INSERT INTO items (bill_id, name, qty, cents) VALUES (?, ?, ?, ?)');
      for (const i of items) insert.run(id, i.name, i.qty, i.cents);
      const personId = this.insertPerson(id, personName);
      this.db.prepare('UPDATE bills SET payer_id = ? WHERE id = ?').run(personId, id);
      return { id, personId };
    });
  }

  deleteExpired(now = Date.now()) {
    this.db.prepare('DELETE FROM bills WHERE created_at < ?').run(now - LIMITS.days * 86_400_000);
  }

  private insertPerson(billId: string, name: string) {
    return Number(this.db.prepare('INSERT INTO people (bill_id, name) VALUES (?, ?)').run(billId, name).lastInsertRowid);
  }

  addPerson(billId: string, name: string) {
    return this.tx(() => {
      const id = this.insertPerson(billId, name);
      this.touch(billId);
      return id;
    });
  }

  setPayer(billId: string, personId: number) {
    this.tx(() => {
      this.db.prepare('UPDATE bills SET payer_id = ? WHERE id = ?').run(personId, billId);
      this.touch(billId);
    });
  }

  setShared(billId: string, itemId: number, shared: boolean) {
    this.tx(() => {
      this.db.prepare('UPDATE items SET shared = ? WHERE id = ? AND bill_id = ?').run(Number(shared), itemId, billId);
      this.touch(billId);
    });
  }

  setClaim(billId: string, itemId: number, personId: number, weight: number) {
    this.tx(() => {
      if (weight === 0) {
        this.db.prepare('DELETE FROM claims WHERE item_id = ? AND person_id = ?').run(itemId, personId);
      } else {
        this.db
          .prepare('INSERT INTO claims VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET weight = excluded.weight')
          .run(itemId, personId, weight);
      }
      this.touch(billId);
    });
  }

  getBill(id: string): Bill | null {
    const bill = this.db.prepare('SELECT title, rev, payer_id FROM bills WHERE id = ?').get(id) as
      | { title: string; rev: number; payer_id: number | null }
      | undefined;
    if (!bill) return null;
    const people = this.db.prepare('SELECT id, name FROM people WHERE bill_id = ? ORDER BY id').all(id) as Bill['people'];
    const items = this.db
      .prepare('SELECT id, name, qty, cents, shared FROM items WHERE bill_id = ? ORDER BY id')
      .all(id) as ItemRow[];
    const claims = this.db
      .prepare(
        `SELECT item_id, person_id, weight FROM claims
         JOIN items ON items.id = item_id WHERE bill_id = ? ORDER BY person_id`,
      )
      .all(id) as { item_id: number; person_id: number; weight: number }[];
    return {
      id,
      rev: bill.rev,
      title: bill.title,
      payerId: bill.payer_id,
      people: people.map((p) => ({ ...p })),
      items: items.map((i) => ({
        ...i,
        shared: i.shared === 1,
        claims: claims.filter((c) => c.item_id === i.id).map((c) => ({ personId: c.person_id, weight: c.weight })),
      })),
    };
  }

  close() {
    this.db.close();
  }
}
