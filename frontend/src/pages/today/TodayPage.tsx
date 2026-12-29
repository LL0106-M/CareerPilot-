import { ArrowRight, ArrowUpRight, ChatCircleDots, Lightbulb, PaperPlaneTilt } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Bobo } from '../../components/bobo/Bobo'
import { api, type ConversationSummary } from '../../data/api'
import { useDashboard } from '../../hooks/useDashboard'

export function TodayPage() {
  const navigate = useNavigate()
  const { data, loading, error, reload } = useDashboard()
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [chatDraft, setChatDraft] = useState('')
  const [idea, setIdea] = useState('')
  const [ideaState, setIdeaState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [showNote, setShowNote] = useState(false)
  useEffect(() => {
    let live = true
    void api.getConversations().then((result) => { if (live && Array.isArray(result.items)) setConversations(result.items) }).catch(() => undefined)
    return () => { live = false }
  }, [])
  const latest = conversations[0]
  const exploration = data?.exploration_views?.find((item) => item.thread.status === 'active')
  const nextTask = data?.journey.find((item) => item.state === '进行中') || data?.journey.find((item) => item.state === '准备开始')
  function openChat(draft = chatDraft, supportMode?: 'listen' | 'organize' | 'explore') {
    navigate('/chat', { state: { draft: draft.trim(), supportMode } })
  }
  async function saveIdea() {
    if (!idea.trim() || ideaState === 'saving') return
    setIdeaState('saving')
    try { await api.createIdea(idea.trim()); setIdea(''); setIdeaState('saved') }
    catch { setIdeaState('error') }
  }
  return (
    <div className="today-notebook">
      <header className="notebook-topline"><span>YOUR CAREER NOTEBOOK</span><span>{new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })}</span></header>
      <section className="today-welcome">
        <div><p className="welcome-overline"><span /> 泊泊在这里</p><h1>未来的事，<br /><em>我们慢慢聊。</em></h1><p className="welcome-description">那些还没想清楚的、想试一试的，<br />都可以从这里开始。</p></div>
        <div className="today-bobo"><Bobo mood="idle" size={240} /><span>at your own pace.</span></div>
      </section>
      <section className="today-composer">
        <label htmlFor="home-chat-input">现在，想从哪里开始？</label>
        <textarea id="home-chat-input" rows={2} value={chatDraft} onChange={(event) => setChatDraft(event.target.value)} placeholder="说说最近在想什么，不用组织好语言……" onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); openChat() } }} />
        <div><span>不需要准备好一个问题</span><button type="button" aria-label="进入对话" onClick={() => openChat()}>和泊泊聊聊 <PaperPlaneTilt size={18} /></button></div>
      </section>
      <div className="conversation-starters" aria-label="选择聊天方式">
        <button type="button" onClick={() => openChat('', 'listen')}><ChatCircleDots size={18} /> 只想说说话 <ArrowUpRight size={14} /></button>
        <button type="button" onClick={() => openChat('最近有些想法，想请你帮我理一理。', 'organize')}>帮我理理思路 <ArrowUpRight size={14} /></button>
        <button type="button" onClick={() => openChat('我想探索新的可能，但还没有明确的方向。', 'explore')}>看看新的可能 <ArrowUpRight size={14} /></button>
      </div>
      <section className="today-continuity" aria-label="接着上次的进展">
        <div className="section-heading"><h2>{latest || exploration || nextTask ? '接着上次，或者重新开始' : '把想法留住，把下一步变小'}</h2><Link to="/compass">我的探索 <ArrowUpRight size={15} /></Link></div>
        {loading && <p className="quiet-status" role="status">正在找回你的近况…</p>}
        {error && <p className="quiet-status" role="alert">暂时没能找回近况，你仍然可以开始聊天。<button type="button" onClick={() => void reload()}>重试</button></p>}
        <div className="continuity-grid">
          <article className="continuity-note"><span className="note-index">01 / 还想继续聊的</span><h3>{latest?.title || exploration?.thread.working_question || '不必马上有一个职业答案'}</h3><p>{exploration?.active_hook?.user_need || '从兴趣、困惑，或最近的一次经历开始。'}</p><Link to="/chat" state={latest ? { conversationId: latest.id } : { draft: exploration?.thread.working_question || '' }}> {latest ? '继续这段对话' : '和泊泊聊聊'} <ArrowRight size={17} /></Link></article>
          <article className="continuity-note peach"><span className="note-index">02 / 一件小事就好</span><h3>{nextTask?.title || '一个念头，也值得记下来'}</h3><p>{nextTask ? nextTask.why || '试过之后，再回来看看自己的感受。' : '还没想好要不要行动？先留住它，不用立刻做决定。'}</p>{nextTask ? <Link to="/journey">看看这一步 <ArrowRight size={17} /></Link> : <button type="button" onClick={() => setShowNote(true)}>记一个想法 <Lightbulb size={17} /></button>}</article>
        </div>
        {exploration?.bobo_commitment && <Link className="today-update" to="/compass"><span>泊泊的跟进 · {({ queued: '等待处理', running: '正在整理', completed: '已整理', failed: '暂未完成' } as Record<string, string>)[exploration.bobo_commitment.status] || exploration.bobo_commitment.status}</span><strong>{exploration.bobo_commitment.description}</strong><ArrowUpRight size={18} /></Link>}
      </section>
      <div className="today-quick-note">
        <button className="note-toggle" type="button" aria-expanded={showNote} onClick={() => setShowNote(!showNote)}><Lightbulb size={18} /> 随手记一个想法 <span>{showNote ? '−' : '+'}</span></button>
        {showNote && <form onSubmit={(event) => { event.preventDefault(); void saveIdea() }}><input autoFocus aria-label="记录一个小想法" value={idea} onChange={(event) => { setIdea(event.target.value); setIdeaState('idle') }} placeholder="一个念头、一件小事，都可以。" /><button type="submit" disabled={!idea.trim() || ideaState === 'saving'}>{ideaState === 'saving' ? '正在保存…' : '收下这个想法'}</button></form>}
        <p role="status">{ideaState === 'saved' ? '已经替你收好了。' : ideaState === 'error' ? '暂时没有存好，再试一次。' : ''}</p>
      </div>
      <footer className="notebook-footer"><span>慢慢来，也是在往前走。</span><small>CAREERPILOT · WITH BOBO</small></footer>
    </div>
  )
}
