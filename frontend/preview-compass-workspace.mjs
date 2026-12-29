// Synthetic visual-QA fixtures. NOT the application backend; restart resets these records.
export function createCompassPreview() {
  const stamp = () => new Date().toISOString()
  const dirs = [
    { id: 'preview-direction', label: '产品经理', status: 'confirmed', reason: '喜欢把模糊的问题梳理清楚，想了解这是不是适合自己的日常工作。', context: { organization_type: '国央企 / 互联网', industry: '供应链与企业服务' }, version: 1, source_kind: 'manual', source_quote: '', created_at: stamp(), updated_at: stamp() },
    { id: 'preview-design', label: '用户研究', status: 'confirmed', reason: '也想看看更接近用户访谈和研究的工作。', context: {}, version: 1, source_kind: 'manual', source_quote: '', created_at: stamp(), updated_at: stamp() },
  ]
  const entries = [
    { id: 'preview-interest', direction_id: dirs[0].id, kind: 'interest', content: '我喜欢分析需求、梳理流程，但不确定自己是否喜欢长期协调推进。', resolution: null },
    { id: 'preview-question', direction_id: dirs[0].id, kind: 'question', content: '国央企的产品岗位，实际工作和互联网公司有什么区别？', resolution: 'open' },
    { id: 'preview-experience', direction_id: dirs[0].id, kind: 'experience', content: '做过一次校园工具项目，负责需求访谈和原型设计。', resolution: null },
  ].map(item => ({ ...item, confirmation: 'confirmed', state: 'active', source: { kind: 'manual', reference: null }, version: 1, created_at: stamp(), updated_at: stamp() }))
  const ideas = [{ id: 'preview-idea', title: '想把实习经历整理成一张流程图', raw_text: '想把实习经历整理成一张流程图，看看自己在哪一部分最有兴趣。', stage: 'captured', authorization: 'granted', memory_status: 'active', version: 1, links: [], created_at: stamp(), updated_at: stamp() }]
  return (path, method, input, query) => {
    if (path === '/compass/workspace') return { directions: dirs }
    if (path === '/compass/ideas') {
      const filter = query.get('filter') || 'unlinked'
      const filtered = ideas.filter(i => filter === 'archived' ? i.stage === 'archived' : i.stage !== 'archived' && i.links.some(l => l.state === 'active') === (filter === 'linked'))
      return { items: filtered, next_offset: null }
    }
    if (path === '/ideas' && method === 'POST') { const idea = { id: crypto.randomUUID(), title: input.title, raw_text: input.raw_text, stage: 'captured', authorization: 'granted', memory_status: 'active', version: 1, links: [], created_at: stamp(), updated_at: stamp() }; ideas.unshift(idea); return idea }
    if (path === '/compass/directions' && method === 'POST') { const d = { ...input, id: crypto.randomUUID(), status: 'confirmed', version: 1, source_kind: 'manual', source_quote: '', created_at: stamp(), updated_at: stamp() }; dirs.unshift(d); return d }
    const directionPath = path?.match(/^\/compass\/directions\/([^/]+)(.*)$/)
    if (directionPath) {
      const d = dirs.find(item => item.id === directionPath[1]); if (!d) return undefined
      const suffix = directionPath[2]
      if (suffix === '/workspace') return { direction: d, entries: { status: 'ready', items: entries.filter(e => e.direction_id === d.id) }, linked_ideas: { status: 'ready', items: ideas.filter(i => i.links.some(l => l.direction_id === d.id && l.state === 'active')) }, role_info: { status: 'ready', items: [] }, section_errors: {} }
      if (!suffix && method === 'PATCH') { Object.assign(d, input, { version: d.version + 1, updated_at: stamp() }); return d }
      if (suffix === '/entries' && method === 'POST') { const e = { id: crypto.randomUUID(), direction_id: d.id, kind: input.kind, content: input.content, confirmation: 'confirmed', state: 'active', resolution: ['question', 'concern'].includes(input.kind) ? 'open' : null, source: { kind: 'manual', reference: null }, version: 1, created_at: stamp(), updated_at: stamp() }; entries.push(e); return e }
      if (suffix.startsWith('/entries/') && method === 'PATCH') { const e = entries.find(item => item.id === suffix.slice(9)); if (e) { Object.assign(e, input, { version: e.version + 1, updated_at: stamp() }); return e } }
    }
    const linkPath = path?.match(/^\/ideas\/([^/]+)\/directions\/([^/]+)$/)
    if (linkPath) {
      const idea = ideas.find(i => i.id === linkPath[1]); const d = dirs.find(i => i.id === linkPath[2]); if (!idea || !d) return undefined
      let link = idea.links.find(l => l.direction_id === d.id)
      if (!link) { link = { direction_id: d.id, direction_label: d.label, direction_status: d.status, version: 0 }; idea.links.push(link) }
      Object.assign(link, { state: method === 'DELETE' ? 'removed' : 'active', version: link.version + 1 }); return link
    }
    const stage = path?.match(/^\/ideas\/([^/]+)\/stage$/)
    if (stage) { const idea = ideas.find(i => i.id === stage[1]); if (idea) { idea.stage = input.stage; idea.version++; return idea } }
    return undefined
  }
}
