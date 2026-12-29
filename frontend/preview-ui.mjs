// Isolated visual-QA server: synthetic data only; never used by the production build.
// Run: node preview-ui.mjs. The real application continues to use its normal API.
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { createCompassPreview } from './preview-compass-workspace.mjs'
import { showcaseData } from './preview-showcase.mjs'

const compassPreview = createCompassPreview()

const tasks = [{ id: 'preview-task', title: '和一位做产品的朋友聊聊真实工作', state: '进行中', due: '本周', related: '探索产品工作', why: '先了解工作的日常，再判断它是不是你想要的。' }]
const conversations = [{ id: 'preview-conversation', title: '稳定和创造之间，我想找到自己的位置', updated_at: new Date().toISOString(), message_count: 2 }]
const messages = [{ role: 'user', content: '我想做更有创造性的工作，但也在意稳定。' }, { role: 'agent', content: '这两件事不一定矛盾。我们可以先看看：现在的工作里，哪些时刻让你感到有创造力？' }]
const direction = { id: 'preview-direction', label: '探索产品工作', status: 'candidate', branches: [], branch_count: 0, unknown_count: 2 }
const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-ui-preview',
  plugins: [react(), { name: 'isolated-ui-preview', configureServer(server) {
    server.middlewares.use('/v1', async (req, res, next) => {
      const path = req.url?.split('?')[0].replace(/^\/me\//, '/')
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      let body = ''
      for await (const chunk of req) body += chunk
      const input = body ? JSON.parse(body) : {}
      const showcase = req.method === 'GET' || path === '/journey-workspaces/actions/preview-task' ? showcaseData(path) : undefined
      if (showcase !== undefined) { res.end(JSON.stringify(showcase)); return }
      const workspaceData = compassPreview(path, req.method, input, new URLSearchParams(req.url?.split('?')[1] || ''))
      if (workspaceData !== undefined) { res.end(JSON.stringify(workspaceData)); return }
      let data
      if (path === '/auth/me') data = { id: 'preview', username: '预览 · 演示数据', email: 'preview@example.invalid' }
      else if (path === '/dashboard') data = { hypotheses: [], journey: tasks, ideas: [], dreaming: [], memories: [] }
      else if (path === '/conversations') data = { items: conversations }
      else if (path === '/conversations/preview-conversation') data = { id: 'preview-conversation', messages }
      else if (path === '/compass') data = { directions: [direction], records: [{ id: 'preview-record', kind: 'concern', content: '想做更有创造性的事，也希望保留稳定的生活。' }], focus_question: '产品工作的日常，和我想象中的一样吗？', recent_ideas: [] }
      else if (path === '/compass/directions/preview-direction') data = { direction, source: { quote: '想多了解一下产品工作' }, branches: [], records: [], job_sources: [], evidence: [], open_questions: ['我喜欢的是产品工作的日常，还是对它的想象？'], recent_journey: null }
      else if (path === '/documents' || ['/knowledge/jobs', '/knowledge/learning', '/knowledge/interview-archive'].includes(path)) data = { items: [] }
      else if (path?.startsWith('/knowledge/') && path.endsWith('/refresh')) data = { processed: 0, saved: 0, collection_jobs: [] }
      else if (path === '/relationship/profile') data = { dimensions: [] }
      else if (path?.startsWith('/journey/') && req.method === 'PATCH') { Object.assign(tasks[0], input); data = tasks[0] }
      else if (path === '/ideas') data = { id: 'preview-idea', title: input.title || input.content, stage: 'captured' }
      else if (path === '/chat/stream') {
        const reply = '这是一段界面预览回复，不调用模型。正式运行时，这里会使用你配置的后端。你可以继续检查聊天方式、历史记录和页面布局。'
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
        res.end(`event: completed\ndata: ${JSON.stringify({ conversation_id: 'preview-conversation', reply, result_status: 'completed', support_mode: input.support_mode || 'listen', memory_write_status: 'skipped' })}\n\n`)
        return
      } else { res.statusCode = 404; data = { detail: '此页面尚未配置演示数据，请在真实后端运行。' } }
      res.end(JSON.stringify(data))
    })
  }}],
  server: { host: '127.0.0.1', port: Number(process.env.CAREERPILOT_PREVIEW_PORT || 5174), strictPort: true },
})
await server.listen()
server.printUrls()
