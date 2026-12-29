"""Durable in-app reminders. No browser permission or external delivery is implied."""
from datetime import UTC, datetime, timedelta
from uuid import uuid4


class JourneyReminders:
    def __init__(self, product):
        self.db = product._connection
        self.lock = product.compass_workspace.lock
        self.db.execute('''CREATE TABLE IF NOT EXISTS journey_reminders (
            id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, task_id TEXT NOT NULL,
            start_at TEXT NOT NULL, reminder_minutes INTEGER NOT NULL,
            created_at TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0,
            UNIQUE(owner_id, task_id, start_at, reminder_minutes))''')
        self.db.commit()

    def process(self, at=None):
        at = at or datetime.now(UTC)
        with self.lock, self.db:
            tasks = self.db.execute("SELECT * FROM journey_tasks WHERE start_at IS NOT NULL AND reminder_minutes IS NOT NULL AND state!='已完成'").fetchall()
            for task in tasks:
                try:
                    start = datetime.fromisoformat(task['start_at'].replace('Z', '+00:00'))
                    if start.tzinfo is None or start - timedelta(minutes=task['reminder_minutes']) > at:
                        continue
                except (ValueError, TypeError, OverflowError):
                    continue
                self.db.execute('''INSERT OR IGNORE INTO journey_reminders
                    (id,owner_id,task_id,start_at,reminder_minutes,created_at) VALUES (?,?,?,?,?,?)''',
                    (str(uuid4()), task['owner_id'], task['id'], task['start_at'], task['reminder_minutes'], at.isoformat()))

    def list(self, owner):
        rows = self.db.execute('''SELECT r.*,t.title FROM journey_reminders r JOIN journey_tasks t
            ON r.owner_id=t.owner_id AND r.task_id=t.id
            WHERE r.owner_id=? AND t.state!='已完成' AND r.start_at=t.start_at
            AND r.reminder_minutes=t.reminder_minutes ORDER BY r.created_at DESC LIMIT 100''', (owner,))
        return [{k: (bool(row[k]) if k == 'read' else row[k]) for k in row.keys() if k != 'owner_id'} for row in rows]

    def acknowledge(self, owner, identifier):
        with self.lock, self.db:
            return self.db.execute('UPDATE journey_reminders SET read=1 WHERE owner_id=? AND id=?', (owner, identifier)).rowcount == 1
