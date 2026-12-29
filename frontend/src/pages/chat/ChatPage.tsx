import { CaretDoubleLeft, CaretDoubleRight, FolderSimple, Paperclip, PaperPlaneTilt, Plus, SidebarSimple } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { Bobo } from '../../components/bobo/Bobo'
import { clearCompanionConversationId, saveCompanionConversationId } from '../../components/bobo/companionSession'
import { MessageContent } from '../../components/chat/MessageContent'
import { api, type CompassRecord, type CompassUpdateBatch, type ConversationSummary, type DashboardResponse, type DirectionSignal } from '../../data/api'

interface ChatMessage { role: 'user' | 'agent'; content: string }
type SupportMode = 'auto' | 'listen' | 'organize' | 'explore' | 'act'
interface ChatLocationState { draft?: string; conversationId?: string; supportMode?: SupportMode }

const WELCOME_MESSAGE: ChatMessage = { role: 'agent', content: '我在。你可以从一件很小、还没想清楚的事开始。' }

function conversationTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '最近'
  const today = new Date()
  if (date.toDateString() === today.toDateString()) return '刚刚'
  return date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })
}

export function ChatPage() {
  const locationState = useLocation().state as ChatLocationState | null
  const initialDraft = locationState?.draft || ''
  const initialConversationId = locationState?.conversationId
  const [input, setInput] = useState(initialDraft)
  const [conversationId, setConversationId] = useState<string>()
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [dashboard, setDashboard] = useState<DashboardResponse>()
  const [historyStatus, setHistoryStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [contextStatus, setContextStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE])
  const [sending, setSending] = useState(false)
  const [runId, setRunId] = useState<string>()
  const [runStatus, setRunStatus] = useState('')
  const [cancelling, setCancelling] = useState(false)
  useEffect(() => {
    if (!runId || !sending) return
    let active = true
    const read = () => void api.getRun(runId).then(run => {
      if (active) setRunStatus(run.cancellation_requested ? '已请求停止，正在等待安全退出…' : `正在${({ understand: '理解问题', plan: '整理计划', execute: '准备回复', verify: '核对结果', learn: '保存结果' } as Record<string, string>)[run.stage] || '处理'} · 第 ${run.step} 步`)
    }).catch(() => { if (active) setRunStatus('回复仍在处理中，暂时无法读取详细进度。') })
    read()
    const timer = window.setInterval(read, 2000)
    return () => { active = false; window.clearInterval(timer) }
  }, [runId, sending])
  async function cancelRun() {
    if (!runId || cancelling) return
    setCancelling(true)
    try { await api.cancelRun(runId); setRunStatus('已请求停止，正在等待安全退出…') }
    catch { setRunStatus('停止请求未确认，任务可能已经结束，请稍后重试。'); setCancelling(false) }
  }
  const [error, setError] = useState('')
  const [historyOpen, setHistoryOpen] = useState(false)
  const [contextOpen, setContextOpen] = useState(false)
  const [supportMode, setSupportMode] = useState<SupportMode>(locationState?.supportMode || 'auto')
  const [correction, setCorrection] = useState<{ id: string; value: string }>()
  const [files, setFiles] = useState<File[]>([])
  const [directionSignal, setDirectionSignal] = useState<DirectionSignal>()
  const [directionMutation, setDirectionMutation] = useState<'idle' | 'saving' | 'error'>('idle')
  const [compassUpdate, setCompassUpdate] = useState<CompassUpdateBatch>()
  const [compassRecord, setCompassRecord] = useState<CompassRecord>()
  const endRef = useRef<HTMLDivElement>(null)
  const selectionRequestRef = useRef(0)

  async function loadConversations(showLoading = true) {
    if (showLoading) setHistoryStatus('loading')
    try {
      const response = await api.getConversations()
      if (Array.isArray(response.items)) setConversations(response.items)
      setHistoryStatus('ready')
    } catch (reason) {
      setHistoryStatus('error')
      throw reason
    }
  }

  async function loadDashboard() {
    setContextStatus('loading')
    try {
      setDashboard(await api.getDashboard())
      setContextStatus('ready')
    } catch (reason) {
      setContextStatus('error')
      throw reason
    }
  }

  useEffect(() => {
    void loadConversations().catch(() => undefined)
    void loadDashboard().catch(() => undefined)
  }, [])

  useEffect(() => {
    if (initialConversationId) void openConversation(initialConversationId)
  }, [initialConversationId])

  useEffect(() => {
    if (typeof endRef.current?.scrollIntoView === 'function') endRef.current.scrollIntoView({ behavior: 'smooth' })
  }, [messages, sending])

  async function openConversation(id: string) {
    if (sending) return
    const requestId = ++selectionRequestRef.current
    setError('')
    try {
      const detail = await api.getConversation(id)
      if (requestId !== selectionRequestRef.current) return
      setConversationId(detail.id)
      saveCompanionConversationId(detail.id)
      setMessages(detail.messages)
      setDirectionSignal(undefined)
      setCompassUpdate(undefined)
      setCompassRecord(undefined)
      setCorrection(undefined)
      setHistoryOpen(false)
    } catch (reason) {
      if (requestId !== selectionRequestRef.current) return
      setError(reason instanceof Error ? reason.message : '暂时无法打开这段对话。')
    }
  }

  function startNewConversation() {
    if (sending) return
    selectionRequestRef.current += 1
    setMessages([{ role: 'agent', content: '新的这一页，从哪里开始？' }])
    setConversationId(undefined)
    clearCompanionConversationId()
    setDirectionSignal(undefined)
    setCompassUpdate(undefined)
    setCompassRecord(undefined)
    setCorrection(undefined)
    setHistoryOpen(false)
    setContextOpen(false)
    setInput('')
    setFiles([])
    setError('')
  }

  async function send() {
    const text = input.trim()
    if (!text || sending) return
    selectionRequestRef.current += 1
    setMessages((previous) => [...previous, { role: 'user', content: text }, { role: 'agent', content: '' }])
    setInput('')
    setError('')
    setSending(true)
    setRunId(undefined); setRunStatus('正在准备…'); setCancelling(false)
    try {
      const uploaded = files.length > 0
        ? await Promise.all(files.map((file) => api.uploadDocument(file, '其他资料')))
        : []
      const attachmentContext = uploaded.length > 0
        ? `\n\n[本轮已上传到个人知识库的资料：${uploaded.map((item) => `${item.title}（${item.id}）`).join('、')}。请结合可用的资料状态回应；若仍在解析，请明确说明。]`
        : ''
      const message = `${text}${attachmentContext}`
      const response = await api.chatStream(
        { message, ...(conversationId ? { conversation_id: conversationId } : {}), ...(supportMode !== 'auto' ? { support_mode: supportMode } : {}) },
        (delta) => setMessages((previous) => previous.map((item, index) => (
          index === previous.length - 1 && item.role === 'agent'
            ? { ...item, content: item.content + delta }
            : item
        ))),
        setRunId,
      )
      setConversationId(response.conversation_id)
      saveCompanionConversationId(response.conversation_id)
      setDirectionSignal(response.direction_signal)
      setCompassUpdate(response.compass_update_batch)
      setCompassRecord(response.compass_record)
      setMessages((previous) => previous.map((item, index) => (
        index === previous.length - 1 && item.role === 'agent'
          ? { ...item, content: response.reply }
          : item
      )))
      setFiles([])
      void loadConversations(false).catch(() => undefined)
    } catch (reason) {
      setMessages((previous) => previous.slice(0, -2))
      setError(reason instanceof Error ? reason.message : '这次没有送达，再试一次。')
      setInput(text)
    } finally {
      setSending(false)
      setRunId(undefined)
    }
  }

  async function acceptDirection() {
    if (!directionSignal || directionSignal.status === 'accepted') return
    setDirectionMutation('saving')
    try {
      await api.acceptDirectionSignal(directionSignal.id)
      setDirectionSignal({ ...directionSignal, status: 'accepted' })
      setDirectionMutation('idle')
      void loadDashboard().catch(() => undefined)
    } catch {
      setDirectionMutation('error')
    }
  }

  async function undoCompassUpdate() {
    if (!compassUpdate || compassUpdate.status === 'undone') return
    try {
      await api.undoCompassUpdate(compassUpdate.id)
      setCompassUpdate({ ...compassUpdate, status: 'undone', items: compassUpdate.items.map((item) => ({ ...item, status: 'undone' })) })
      void loadDashboard().catch(() => undefined)
    } catch {
      setError('这次没有撤销成功，请重试。')
    }
  }

  async function correctCompassItem() {
    if (!compassUpdate || !correction?.value.trim()) return
    const value = correction.value.trim()
    try {
      setDirectionMutation('saving')
      setCompassUpdate(await api.correctCompassUpdateItem(compassUpdate.id, correction.id, value))
      setCorrection(undefined)
      await loadDashboard()
      setDirectionMutation('idle')
    } catch {
      setDirectionMutation('error')
    }
  }

  const latestDream = dashboard?.dreaming[0]
  const pendingHypothesis = dashboard?.hypotheses.find((item) => !['已确认', 'confirmed', 'rejected'].includes(item.status)) || dashboard?.hypotheses[0]

  return (
    <section className={`chat-workspace${historyOpen ? '' : ' history-closed'}${contextOpen ? '' : ' context-closed'}`}>
      <aside className="chat-history glass-card" aria-label="历史对话">
        <div className="chat-panel-head"><span>聊过的事情</span><button type="button" aria-label="收起历史对话" onClick={() => setHistoryOpen(false)}><CaretDoubleLeft /></button></div>
        <button className="new-chat-button" type="button" onClick={startNewConversation} disabled={sending}><Plus /> 新对话</button>
        <div className="conversation-folder"><FolderSimple weight="duotone" /> 最近对话 <span>{conversations.length}</span></div>
        {historyStatus === 'loading' && conversations.length === 0 && <p className="conversation-empty">正在加载历史对话…</p>}
        {historyStatus === 'error' && <div className="conversation-empty"><p>历史对话加载失败</p><button type="button" onClick={() => void loadConversations().catch(() => undefined)}>重新加载历史对话</button></div>}
        {historyStatus === 'ready' && conversations.length === 0 && <p className="conversation-empty">还没有保存的对话</p>}
        {conversations.map((conversation) => (
          <button className={`conversation-item${conversation.id === conversationId ? ' active' : ''}`} type="button" key={conversation.id} disabled={sending} onClick={() => void openConversation(conversation.id)}>
            <strong>{conversation.title}</strong><span>{conversationTime(conversation.updated_at)}</span>
          </button>
        ))}
      </aside>
      {!historyOpen && <button className="panel-reopen history-reopen" type="button" aria-label="展开历史对话" onClick={() => { setHistoryOpen(true); setContextOpen(false) }}><SidebarSimple /><span>聊过的事</span></button>}
      <button className="chat-start-over" type="button" onClick={startNewConversation} disabled={sending}><Plus size={16} />开启新对话</button>
      <div className="chat-center">
        <header className="chat-titlebar"><div><p className="eyebrow">A conversation with Bobo</p><h1>慢慢说，我们一起把它想清楚。</h1></div><Bobo mood={sending ? 'thinking' : 'listen'} size={78} /></header>
        <div className="chat-stream" aria-live="polite">
          {messages.map((message, index) => (
            <div key={`${message.role}-${index}`} className={`chat-message ${message.role}${!message.content ? ' typing' : ''}`}>
              {message.content ? <MessageContent content={message.content} /> : <><i /><i /><i /></>}
            </div>
          ))}
          {directionSignal && <div className="direction-signal-prompt glass-card" role="status">
            {directionSignal.status === 'accepted'
              ? <><small>罗盘已更新</small><strong>“{directionSignal.label}”已经加入罗盘。</strong><p>加入罗盘不等于开启航程，你可以之后再决定。</p></>
              : <><small>可能的方向</small><strong>要把“{directionSignal.label}”加入罗盘吗？</strong><p>{directionSignal.reason}</p><div><button type="button" className="primary-button" onClick={() => void acceptDirection()} disabled={directionMutation === 'saving'}>{directionMutation === 'saving' ? '正在加入…' : '加入罗盘'}</button><button type="button" className="text-button" onClick={() => setInput(`我想再聊清楚“${directionSignal.label}”这个方向`)}>再聊清楚一点</button></div>{directionMutation === 'error' && <em>这次没有加入成功，请重试。</em>}</>}
          </div>}
          {(compassUpdate || compassRecord) && <div className="inline-understanding"><p>{compassUpdate ? compassUpdate.status === 'undone' ? '这次整理已撤销。' : `已整理到你的探索：${compassUpdate.items.filter((item) => item.status === 'applied').map((item) => item.value).join(' · ') || '有一些线索等你确认'}` : `已留下这条记录：${compassRecord?.content}`}</p><button type="button" onClick={() => { setContextOpen(true); setHistoryOpen(false) }}>查看、纠正或撤销</button></div>}
          <div ref={endRef} />
        </div>
        <div className="chat-composer glass-strong">
          <div className="support-mode" role="group" aria-label="你希望泊泊怎么陪你">{([['auto', '自然聊'], ['listen', '先听我说'], ['organize', '帮我理清'], ['explore', '一起探索'], ['act', '走一小步']] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={supportMode === value} onClick={() => setSupportMode(value)} disabled={sending}>{label}</button>)}</div>
          {files.length > 0 && <div className="file-chips">{files.map((file, index) => <span key={`${file.name}-${index}`}>{file.name}<button type="button" aria-label={`移除附件${file.name}`} disabled={sending} onClick={() => setFiles((current) => current.filter((_, i) => i !== index))}>×</button></span>)}</div>}
          <textarea aria-label="给泊泊发送消息" rows={2} value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send() } }} placeholder="写下一点想法，或者告诉我你现在的感受……" />
          <div className="composer-tools"><label className="attach-button"><Paperclip /> 附件<input type="file" multiple disabled={sending} accept=".pdf,.docx,.txt,.md" onChange={(event) => setFiles(Array.from(event.target.files || []))} /></label><span>Enter 发送 · Shift + Enter 换行</span><button type="button" aria-label="发送" onClick={() => void send()} disabled={!input.trim() || sending}><PaperPlaneTilt weight="fill" /></button></div>
          {sending && <div role="status">{runStatus}{runId && <button type="button" disabled={cancelling} onClick={() => void cancelRun()}>{cancelling ? '等待停止' : '请求停止'}</button>}</div>}
          {error && <div className="chat-error" role="alert">{error}</div>}
        </div>
      </div>
      <aside className="chat-context glass-card" aria-label="关联内容">
        <div className="chat-panel-head"><span>泊泊帮你留下的</span><button type="button" aria-label="收起关联内容" onClick={() => setContextOpen(false)}><CaretDoubleRight /></button></div>
        {compassUpdate ? <div className="turn-understanding">
          <p className="context-label">本轮刚刚理解</p>
          <div className="understanding-list">{compassUpdate.items.map((item) => <div className={`understanding-item ${item.status}`} key={item.id}><span>{({direction:'方向',company:'公司',business:'业务',role:'岗位',location:'地点',constraint:'约束',profile:'画像',evidence:'证据'} as const)[item.kind]}</span><strong>{item.value}</strong><small>{item.status === 'pending' ? '等待确认' : item.status === 'undone' ? '已撤销' : '已自动更新'}</small>{compassUpdate.status === 'committed' && <button type="button" className="text-button" onClick={() => setCorrection({ id: item.id, value: item.value })}>纠正</button>}</div>)}</div>
          {correction && <form className="correction-form" onSubmit={(event) => { event.preventDefault(); void correctCompassItem() }}><label htmlFor="correction-value">把这条信息改成</label><input autoFocus id="correction-value" value={correction.value} onChange={(event) => setCorrection({ ...correction, value: event.target.value })} /><div><button type="submit" className="text-button" disabled={!correction.value.trim() || directionMutation === 'saving'}>保存修改</button><button type="button" className="text-button" onClick={() => setCorrection(undefined)}>取消</button></div></form>}
          {directionMutation === 'error' && <p role="alert">修改没有保存，请重试。</p>}
          <blockquote>“{compassUpdate.source_quote}”</blockquote>
          {compassUpdate.status === 'committed' ? <button type="button" className="text-button rail-undo" onClick={() => void undoCompassUpdate()}>撤销本轮更新</button> : <p className="mutation-note">本轮更新已撤销。</p>}
          <div className="current-target-card"><span>当前关联目标</span><strong>{compassUpdate.items.filter((item) => ['direction','company','business','role'].includes(item.kind)).map((item) => item.value).join(' · ')}</strong></div>
          <Link className="primary-button rail-next" to="/compass">去罗盘查看</Link>
        </div> : compassRecord ? <div className="turn-understanding">
          <p className="context-label">这轮对话已进入罗盘</p>
          <div className="current-target-card"><span>{compassRecord.kind === 'concern' ? '你的顾虑' : compassRecord.kind === 'research' ? '资料需求' : '对话记录'}</span><strong>{compassRecord.content}</strong></div>
          <p className="mutation-note">后续可以在罗盘里继续补充、验证或转成行动。</p>
          <Link className="primary-button rail-next" to="/compass">去罗盘查看</Link>
        </div> : <>
          <p className="context-label">泊泊正在留意</p>
          <h2>{latestDream?.summary || pendingHypothesis?.statement || pendingHypothesis?.content || '对话中的线索会在这里慢慢形成。'}</h2>
          {latestDream && <div className="context-card"><span>Dreaming</span><strong>{latestDream.title || latestDream.summary || '新的观察'}</strong><small>来自你的近期复盘</small></div>}
          {pendingHypothesis && <div className="context-card pending"><span>{pendingHypothesis.status || '等待确认'}</span><strong>{pendingHypothesis.statement || pendingHypothesis.content}</strong><small>需要更多真实经历来验证</small></div>}
        </>}
        {contextStatus === 'loading' && <p className="conversation-empty">正在加载关联内容…</p>}
        {contextStatus === 'error' && <div className="conversation-empty"><p>关联内容加载失败</p><button type="button" onClick={() => void loadDashboard().catch(() => undefined)}>重新加载关联内容</button></div>}
        {contextStatus === 'ready' && !compassUpdate && !compassRecord && !latestDream && !pendingHypothesis && <p className="conversation-empty">还没有形成关联线索</p>}
      </aside>
      {!contextOpen && <button className="panel-reopen context-reopen" type="button" aria-label="展开关联内容" onClick={() => { setContextOpen(true); setHistoryOpen(false) }}><SidebarSimple /><span>留下的线索</span></button>}
    </section>
  )
}
