"""Explicit user-confirmed insights and separately confirmed question-linked actions."""

import json
from uuid import uuid4

from careerpilot.compass_question_actions import ActionDraft
from careerpilot.compass_workspace import WorkspaceConflictError, now, payload


class WorkspaceTakeaways:
    def __init__(self, workspaces):
        self.workspaces = workspaces
        self.db, self.store = workspaces.db, workspaces.store
        self.db.executescript('''CREATE TABLE IF NOT EXISTS journey_workspace_takeaways (
            owner_id TEXT NOT NULL,id TEXT NOT NULL,workspace_id TEXT NOT NULL,turn_id TEXT NOT NULL,
            direction_id TEXT NOT NULL,kind TEXT NOT NULL,content TEXT NOT NULL,status TEXT NOT NULL,
            result_id TEXT,version INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL,
            PRIMARY KEY(owner_id,id)
        );''')

    def item(self, owner, identifier):
        row = self.db.execute('SELECT * FROM journey_workspace_takeaways WHERE owner_id=? AND id=?',
                              (owner, identifier)).fetchone()
        if row is None:
            raise LookupError('takeaway not found')
        return payload(row)

    def valid_turn(self, owner, workspace, turn):
        self.workspaces.available(owner, self.workspaces.row(owner, workspace))
        row = self.db.execute('SELECT * FROM journey_workspace_turns WHERE owner_id=? AND workspace_id=? AND id=?',
                              (owner, workspace, turn)).fetchone()
        if row is None:
            raise LookupError('turn not found')
        if row['status'] != 'ready' or not self.workspaces.sources_valid(owner, json.loads(row['sources_json'])):
            raise WorkspaceConflictError('这段对话的资料已变更或回复未完成，请重新核对。')

    def entry(self, owner, direction, kind, content, workspace, turn):
        identifier, stamp = f'entry-{uuid4().hex}', now()
        source_kind = self.workspaces.row(owner, workspace)['kind'] + '_takeaway'
        self.db.execute('''INSERT INTO compass_entries
            (owner_id,id,direction_id,kind,content,confirmation,resolution,state,source_json,created_at,updated_at)
            VALUES (?,?,?,?,?,'confirmed',?,'active',?,?,?)''',
            (owner, identifier, direction, kind, content, 'open' if kind == 'question' else None,
             json.dumps({'kind': source_kind, 'workspace_id': workspace, 'turn_id': turn,
                         'note': '用户确认的想法，不是已发生的经历'}, ensure_ascii=False), stamp, stamp))
        return identifier

    def create(self, owner, workspace, *, turn_id, kind, content, direction_id, expected_version, request_id):
        content = content.strip()
        if kind not in {'question', 'interest', 'action'} or not 1 <= len(content) <= 2000:
            raise ValueError('请填写要保留的问题、兴趣或行动想法。')
        op = dict(op='workspace_takeaway', workspace=workspace, turn=turn_id, kind=kind,
                  content=content, direction=direction_id, version=expected_version)
        with self.workspaces.write():
            identifier = self.store.replay(owner, request_id, op)
            if identifier is None:
                branch = self.workspaces.row(owner, workspace)
                if branch['version'] != expected_version:
                    raise WorkspaceConflictError('对话已有更新，请核对后再保留。')
                self.valid_turn(owner, workspace, turn_id)
                self.store.direction(owner, direction_id, writable=True)
                identifier = f'takeaway-{uuid4().hex}'
                result = None if kind == 'action' else self.entry(owner, direction_id, kind, content, workspace, turn_id)
                self.db.execute('''INSERT INTO journey_workspace_takeaways
                    (owner_id,id,workspace_id,turn_id,direction_id,kind,content,status,result_id,created_at)
                    VALUES (?,?,?,?,?,?,?,?,?,?)''',
                    (owner, identifier, workspace, turn_id, direction_id, kind, content,
                     'draft' if kind == 'action' else 'confirmed', result, now()))
                self.store.remember(owner, request_id, op, identifier)
        return self.item(owner, identifier)

    def drafts(self, owner):
        return [payload(row) for row in self.db.execute('''SELECT t.*,w.title AS workspace_title,w.prompt AS question
            FROM journey_workspace_takeaways t JOIN journey_workspaces w
            ON t.owner_id=w.owner_id AND t.workspace_id=w.id
            WHERE t.owner_id=? AND t.kind='action' AND t.status='draft' ORDER BY t.rowid DESC''', (owner,))]

    def confirm(self, owner, identifier, *, action, question, time_budget_minutes, completion_criteria,
                expected_version, request_id):
        draft = ActionDraft(action=action.strip(), time_budget_minutes=time_budget_minutes,
                            completion_criteria=completion_criteria)
        question = question.strip()
        if not 1 <= len(question) <= 2000:
            raise ValueError('请填写这次行动想了解的问题。')
        op = dict(op='workspace_action', takeaway=identifier, question=question,
                  version=expected_version, **draft.model_dump())
        with self.workspaces.write():
            task_id = self.store.replay(owner, request_id, op)
            if task_id is None:
                item = self.item(owner, identifier)
                if item['kind'] != 'action' or item['status'] != 'draft' or item['version'] != expected_version:
                    raise WorkspaceConflictError('草案已有更新或已经成为行动，请刷新后核对。')
                self.valid_turn(owner, item['workspace_id'], item['turn_id'])
                direction = self.store.direction(owner, item['direction_id'], writable=True)
                question_id = self.entry(owner, direction['id'], 'question', question, item['workspace_id'], item['turn_id'])
                stamp = now()
                journey = self.db.execute('SELECT id FROM journeys WHERE owner_id=? AND direction_id=?',
                                          (owner, direction['id'])).fetchone()
                journey_id = journey['id'] if journey else f'journey-{uuid4().hex}'
                if not journey:
                    self.db.execute('''INSERT INTO journeys
                        (owner_id,id,direction_id,title,status,why,created_at,updated_at)
                        VALUES (?,?,?,?,'active',?,?,?)''',
                        (owner, journey_id, direction['id'], direction['label'], question, stamp, stamp))
                branch = self.db.execute("SELECT id FROM journey_branches WHERE owner_id=? AND journey_id=? AND kind='common'",
                                         (owner, journey_id)).fetchone()
                branch_id = branch['id'] if branch else f'jbranch-{uuid4().hex}'
                if not branch:
                    self.db.execute('''INSERT INTO journey_branches
                        (owner_id,id,journey_id,kind,title,status,priority,rationale,created_at,updated_at)
                        VALUES (?,?,?,'common','围绕问题的小尝试','active',0,?,?,?)''',
                        (owner, branch_id, journey_id, question, stamp, stamp))
                task_id = f'task-{uuid4().hex}'
                self.db.execute('''INSERT INTO journey_tasks
                    (owner_id,id,title,due,state,related,why,journey_id,direction_id,journey_branch_id,
                     created_via,question_id,question_version,criteria_json,source_reference)
                    VALUES (?,?,?,?,'准备开始',?,?,?,?,?,?,?,1,?,?)''',
                    (owner, task_id, draft.action, f'{draft.time_budget_minutes} 分钟', direction['label'], question,
                     journey_id, direction['id'], branch_id, f"{self.workspaces.row(owner, item['workspace_id'])['kind']}_workspace", question_id,
                     json.dumps(draft.completion_criteria, ensure_ascii=False), f'workspace-takeaway:{identifier}'))
                self.db.execute("UPDATE journey_workspace_takeaways SET status='confirmed',result_id=?,version=version+1 WHERE owner_id=? AND id=?",
                                (task_id, owner, identifier))
                self.store.remember(owner, request_id, op, task_id)
        return payload(self.db.execute('SELECT * FROM journey_tasks WHERE owner_id=? AND id=?', (owner, task_id)).fetchone())
