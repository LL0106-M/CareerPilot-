// Synthetic showcase data only. No model, search, private account, or external write.
export function showcaseData(path) {
  const future = {
    id: 'showcase-future', kind: 'future', title: '在产业里，做懂业务的产品经理',
    prompt: '如果选择国央企的产业数字化方向，我会怎样工作和生活？', direction_id: 'preview-direction',
    assumptions: { horizon: '两年后', city: '杭州', organization: '产业数字化 · 企业服务', lifestyle: '稳定的节奏，也保留创造空间' },
    notes: {}, version: 2, turns: [{ id: 'showcase-turn', request_id: 'demo', text: '我喜欢分析问题，但担心工作只剩下协调。这样的未来会是什么样？', status: 'ready', use_sources: 0, sources: [], response: {
      reply: '在这个假设里，我会先走进具体业务，理解一个流程为什么卡住，再和不同角色一起把问题说清楚。创造未必是从零做一个新产品，也可能是让一段反复出错的流程变得可靠。至于协调会占多少时间，还需要用真实岗位和访谈来核实。',
      daily_life: ['了解业务流程，与使用者一起梳理需求', '把需求整理成方案，跟进落地后的反馈'],
      tradeoffs: ['更深入一个行业，也需要耐心积累业务理解'],
      unknowns: ['具体团队中，分析、设计和协调各占多少时间'], source_refs: [],
    } }],
  }
  if (path === '/journey-workspaces/futures') return [future, { ...future, id: 'showcase-future-two', title: '在互联网团队，靠快速试验成长', assumptions: { horizon: '两年后', city: '上海' }, turns: [] }]
  if (path === '/journey-workspaces/showcase-future') return future
  if (path === '/journey-workspaces/showcase-future-two') return { ...future, id: 'showcase-future-two', title: '在互联网团队，靠快速试验成长', turns: [] }
  if (path === '/journey-workspaces/actions/preview-task') return { ...future, id: 'showcase-action', kind: 'action', title: '和一位做产品的朋友聊聊真实工作', notes: { draft: '访谈提纲\n1. 最近一周，你最花时间的工作是什么？\n2. 哪些决定由产品经理推动？\n3. 怎样判断一个需求值得做？', blocker: '想问得具体一点，不只是听到岗位介绍。', budget: '30 分钟', support: '一起完善访谈提纲' }, turns: [] }
  if (path === '/journey-workspaces/drafts' || path === '/reminders') return path === '/reminders' ? { items: [] } : []
  if (path?.endsWith('/research')) return { job: null, snapshot: { id: 'demo-research', created_at: '2026-12-29T10:00:00+08:00', content: {
    fragments: [
      { id: 'f1', theme: 'work', content: '从业务问题出发：梳理需求与流程、形成方案、协同落地，再根据使用反馈迭代。', scope: '合成演示材料，不代表真实招聘要求', source_refs: ['演示材料'], question_ids: [], needs_verification: true },
      { id: 'f2', theme: 'context_difference', content: '比较方向时，需要分别了解服务对象、交付周期、决策方式与团队分工，而不是仅按企业性质判断。', scope: '展示信息整理方式，具体情况需查证', source_refs: ['演示材料'], question_ids: [], needs_verification: true },
    ], sources: [{ id: '演示材料', title: '产品工作观察笔记（合成）', excerpt: '用于界面展示，不是招聘公告，也不是实时岗位研究结果。', availability: 'available', source_kind: 'manual' }],
  } } }
  if (path === '/integrations') return { items: [{ provider_id: 'feishu', capability: 'calendar.create', configured: false, connection_state: 'not_configured', grant_state: 'not_granted', grant_id: null }] }
}
