import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://djfkixzsvllnjwmhdrzs.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_18lDR9aUrx5KXAKErPVhlQ_k9TWp3L8';
const SESSION_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const LOGIN_TIME_KEY = 'personal_sop_login_at';
const INVENTORY_UPLOAD_BUCKET = 'sop-uploads';
const LEARNING_STORAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];
const LEARNING_STORAGE_EXTENSIONS = ['txt', 'pdf', 'csv', 'ppt', 'pptx', 'doc', 'docx', 'xls', 'xlsx', 'png', 'jpg', 'jpeg', 'webp', 'heic', 'heif'];

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: 'personal-sop-agent-auth'
  }
});

const moduleSeeds = [
  ['tasks', '个人任务', 5, '把所有模块产生的下一步统一收口成任务池'],
  ['health', '健康管理', 7, '结构化体检指标、补剂轮换、运动恢复和代谢观察'],
  ['learning', '学习系统', 6, '恢复雅思学习闭环，整合阅读、知识库和职业学习'],
  ['life_sop', '生活 SOP', 5, '先固化体检、旅行、购物补货等高频流程'],
  ['inventory', '物品库存', 3, '先从补剂、医美护理品、宠物用品、证件建立起始库存'],
  ['finance', '财务管理', 7, '建立预算、订阅、保险和投资预实对比'],
  ['relationships', '关系维护', 4, '建立重要关系、宠物照护和边界能量记录'],
  ['reviews', '复盘系统', 4, '建立每周9模块评分、预实对比和下周三件事'],
  ['decisions', '决策记录', 5, '把投资、移民、副业、医美等选择沉淀成决策台账']
];

const moduleOrder = moduleSeeds.map(([moduleKey]) => moduleKey);

let currentUser = null;
let inboxCache = [];
let latestModuleStates = [];
let latestTasks = [];
let latestActiveTasks = [];
let latestTodayTasks = [];
let todayTaskIndex = 0;
let todayTaskSettling = false;
const TASK_SETTLE_MS = 550;
let todayTaskSettleTimer = null;
let latestInventoryItems = [];
let latestInventoryCount = 0;
let latestHealthMetrics = [];
let latestHealthLogs = [];
let selectedHealthMetricVersion = '';
let selectedHealthMovementVersion = '';
let healthReviewRefreshCount = 0;
let latestLifeSops = [];
let latestFinanceRecords = [];
let latestReadingRecords = [];
let latestKnowledgeCards = [];
let latestRelationships = [];
let latestDecisions = [];
let latestReviews = [];
let localAgentConnected = false;
let localAgentProcessing = false;
let sessionBootstrapped = false;
const messageTimers = {};
const pendingHealthAdds = new Set();

const $ = (id) => document.getElementById(id);

function setMsg(id, text) {
  const element = $(id);
  if (element) element.textContent = text || '';
  if (messageTimers[id]) clearTimeout(messageTimers[id]);
  if (id === 'quickMsg' && text) {
    messageTimers[id] = setTimeout(() => {
      const latestElement = $(id);
      if (latestElement?.textContent === text) latestElement.textContent = '';
    }, 3200);
  }
}

function showAuthed(isAuthed, options = {}) {
  $('authView').classList.toggle('hidden', isAuthed);
  $('appView').classList.toggle('hidden', !isAuthed);
  $('logoutBtn').classList.toggle('hidden', !isAuthed);
  $('topNav').classList.toggle('hidden', !isAuthed);
  $('bottomNav').classList.toggle('hidden', !isAuthed);
  if (isAuthed && options.resetPage) showPage('homePage');
}

function showPage(pageId) {
  document.querySelectorAll('.page-view').forEach((section) => {
    section.classList.toggle('hidden', section.id !== pageId);
    section.classList.toggle('active-view', section.id === pageId);
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function markLoginFresh() {
  localStorage.setItem(LOGIN_TIME_KEY, String(Date.now()));
}

function isLoginFresh() {
  const loginAt = Number(localStorage.getItem(LOGIN_TIME_KEY) || 0);
  return Boolean(loginAt) && Date.now() - loginAt <= SESSION_TTL_MS;
}

async function signUp() {
  setMsg('authMsg', '注册中...');
  const email = $('emailInput').value.trim();
  const password = $('passwordInput').value;
  if (!email || !password) return setMsg('authMsg', '请输入邮箱和密码。');
  try {
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) return setMsg('authMsg', error.message);
    if (data.user && data.session) {
      markLoginFresh();
      await handleSession(data.session, { resetPage: true, forceRefresh: true });
      setMsg('authMsg', '注册成功');
    } else {
      setMsg('authMsg', '注册成功，请按 Supabase 邮件设置完成验证后再登录。');
    }
  } catch (error) {
    console.error('signup failed', error);
    setMsg('authMsg', `注册失败：${error.message || error}`);
  }
}

async function login() {
  setMsg('authMsg', '登录中...');
  const email = $('emailInput').value.trim();
  const password = $('passwordInput').value;
  if (!email || !password) return setMsg('authMsg', '请输入邮箱和密码。');
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return setMsg('authMsg', error.message);
    markLoginFresh();
    await handleSession(data.session, { resetPage: true, forceRefresh: true });
  } catch (error) {
    console.error('login failed', error);
    setMsg('authMsg', `登录失败：${error.message || error}`);
  }
}

async function logout() {
  localStorage.removeItem(LOGIN_TIME_KEY);
  await supabase.auth.signOut();
  currentUser = null;
  sessionBootstrapped = false;
  showAuthed(false);
}

async function handleSession(session, options = {}) {
  const nextUser = session?.user || null;
  const userChanged = currentUser?.id !== nextUser?.id;
  currentUser = nextUser;
  if (currentUser && !isLoginFresh()) {
    await logout();
    setMsg('authMsg', '登录已超过 3 天，请重新登录。');
    return;
  }

  showAuthed(!!currentUser, { resetPage: Boolean(options.resetPage) });
  if (currentUser && (options.forceRefresh || userChanged || !sessionBootstrapped)) {
    await checkLocalAgentBridge();
    await ensureProfile();
    await ensureModuleStates();
    await refreshAll();
    sessionBootstrapped = true;
  }
}

async function ensureProfile() {
  const { error } = await supabase.from('profiles').upsert({
    user_id: currentUser.id,
    display_name: currentUser.email,
    timezone: 'Asia/Shanghai'
  }, { onConflict: 'user_id' });
  if (error) console.warn('profile seed failed', error);
}

async function ensureModuleStates() {
  const { data, error } = await supabase
    .from('module_states')
    .select('module_key')
    .eq('user_id', currentUser.id)
    .limit(1);
  if (error) return console.warn('module check failed', error);
  if (data && data.length) return;

  const rows = moduleSeeds.map(([module_key, module_name, score, current_focus]) => ({
    user_id: currentUser.id,
    module_key,
    module_name,
    score,
    current_focus,
    status: 'active'
  }));
  const { error: insertError } = await supabase.from('module_states').insert(rows);
  if (insertError) console.warn('module seed failed', insertError);
}

function guessModule(text) {
  if (hasExplicitSopIntent(text)) return 'life_sop';
  if (isInventoryDominantText(text)) return 'inventory';
  if (isTaskDominantText(text)) return 'tasks';
  if (/睡眠|运动|体重|用药|体检|脱发|饮食|熔断|身体修复|健康修复|不舒服|头疼|胃疼|姨妈|血糖|血压/.test(text)) return 'health';
  if (/账单|订阅|预算|资产|保险|投资|支出|定投/.test(text)) return 'finance';
  if (/雅思|课程|书|笔记|复习|阅读|知识/.test(text)) return 'learning';
  if (/家人|朋友|纪念日|礼物|沟通|宠物|圆圆|团团|甜甜/.test(text)) return 'relationships';
  if (/决定|选择|备选|取舍|为什么|复盘/.test(text)) return 'decisions';
  return 'reviews';
}

function isInventoryDominantText(text = '') {
  const raw = String(text || '');
  const unitPattern = /[一二两三四五六七八九十\d]+(?:\.\d+)?\s*(小包|大盒|小罐|盒|片|包|瓶|支|袋|罐|个|件|张|套|组|板|粒|颗|枚|管|克|毫升|千克|抽|只|条|款|ml|ML|g|kg)/i;
  const itemHint = /面膜|护手霜|补剂|维生素|益生菌|药|食品|证件|耗材|手纸|卫生纸|抽纸|纸巾|纸|洗发水|沐浴露|牙膏|猫粮|狗粮|洗面奶|护发素|漱口水|精华|喷雾|凝胶|乳霜|棉签|洗脸巾/;
  const inventoryAction = /货架|库存|未开封|放(?:在|到)?\s*[^，。；;\n]*?货架|买|买了|入手|收到|新增|增加|补充|用完|过期|数量/;
  const listLike = /[；;\n]/.test(raw) && unitPattern.test(raw);
  if (/货架.*(删|删除|删掉|清空|移除)|(删|删除|删掉|清空|移除).*货架/.test(raw)) return true;
  if (/放(?:在|到)?\s*[^，。；;\n]*?货架/.test(raw)) return true;
  if (listLike && itemHint.test(raw)) return true;
  if (inventoryAction.test(raw) && (unitPattern.test(raw) || itemHint.test(raw))) return true;
  return unitPattern.test(raw) && itemHint.test(raw) && !/(睡眠|运动|体检|血糖|血压|不舒服|头疼|胃疼|姨妈)/.test(raw);
}
function isTaskDominantText(text = '') {
  const raw = String(text || '');
  if (/\bTASK\b|RT\d+TASK|任务|待办|计划|目标|下一步|项目|核心事|deadline|截止/i.test(raw)) return true;
  if (/(今天|今晚|明天|后天).*(整理|处理|验证|完成|提交|准备|复验|报告|材料)|(?:整理|处理|验证|完成|提交|准备|复验).*(报告|材料|修复)/.test(raw)) return true;
  return false;
}

function hasExplicitSopIntent(text = '') {
  return /沉淀.*(?:流程|SOP|sop)|(?:建|做|写|形成|整理).*?(?:SOP|sop|流程|清单|步骤|模板)|下次.*?(?:复用|照着|按这个|按这套)|标准化|操作手册|流程模板|复用流程/.test(text);
}

function updateAgentBridgeUi() {
  const note = $('agentBridgeNote');
  const button = $('quickSaveBtn');
  if (button) button.innerHTML = '↗ 提交';
  if (!note) return;
  note.classList.toggle('hidden', localAgentConnected);
  note.textContent = localAgentConnected ? '' : '未接入Agent 暂计入缓存记录';
}

async function checkLocalAgentBridge() {
  if (!['localhost', '127.0.0.1'].includes(window.location.hostname)) {
    localAgentConnected = false;
    updateAgentBridgeUi();
    return false;
  }
  try {
    const response = await fetch('/agent/context', { method: 'GET' });
    const result = response.ok ? await response.json() : null;
    localAgentConnected = Boolean(result?.has_access_token);
  } catch {
    localAgentConnected = false;
  }
  updateAgentBridgeUi();
  return localAgentConnected;
}

function moduleLabel(moduleKey) {
  const labels = {
    inventory: '物品库存',
    tasks: '个人任务',
    task: '个人任务',
    multi: '多模块',
    unknown: '未归类',
    health: '健康管理',
    finance: '财务管理',
    learning: '学习系统',
    relationships: '关系维护',
    decisions: '决策记录',
    reviews: '复盘系统',
    life_sop: '生活 SOP',
  };
  return labels[moduleKey] || moduleKey || '未归类';
}

function formatDueDateLabel(dueDate) {
  if (!dueDate) return '';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const due = new Date(dueDate + 'T00:00:00');
  const diff = Math.round((due - today) / 86400000);
  if (diff === 0) return '今天';
  if (diff === 1) return '明天';
  if (diff === 2) return '后天';
  return dueDate;
}

function isPendingCandidateRecord(record) {
  return record?.table === 'life_sop_candidate' || (record?.module === 'life_sop' && record?.needs_review);
}

function inferRecordModule(record) {
  if (record?.module) return record.module;
  if (record?.table === 'inventory_batches') return 'inventory';
  if (record?.table === 'tasks') return 'task';
  if (record?.table === 'life_sop_candidate') return 'life_sop';
  return 'unknown';
}

function formatRecordGroupSummary(records, options = {}) {
  const { includeDueDate = false } = options;
  const groups = records.reduce((acc, record) => {
    const moduleKey = inferRecordModule(record);
    if (!acc[moduleKey]) acc[moduleKey] = [];
    acc[moduleKey].push(record);
    return acc;
  }, {});

  return Object.entries(groups).map(([moduleKey, moduleRecords]) => {
    const details = moduleRecords
      .map(record => {
        const title = record.title || record.name || '';
        const due = includeDueDate && record.due_date ? '，' + formatDueDateLabel(record.due_date) : '';
        return title ? title + due : '';
      })
      .filter(Boolean)
      .slice(0, 2)
      .join(includeDueDate ? '；' : '、');
    return moduleLabel(moduleKey) + ' +' + moduleRecords.length + (details ? '（' + details + '）' : '');
  });
}

function formatAgentFeedback(records, options = {}) {
  const { emptyMessage = 'Agent 已检查缓存，目前没有新的可拆解记录。', prefix = '已拆解并写入', includeDueDate = false } = options;
  if (!records.length) return emptyMessage;

  const writtenRecords = records.filter(record => !isPendingCandidateRecord(record));
  const candidateRecords = records.filter(isPendingCandidateRecord);
  const writtenParts = formatRecordGroupSummary(writtenRecords, { includeDueDate });
  const candidateParts = formatRecordGroupSummary(candidateRecords, { includeDueDate }).map(part => part.replace(/^生活 SOP \+/, '生活 SOP 待确认 +'));
  const messages = [];
  if (writtenParts.length) messages.push(prefix + '：' + writtenParts.join('；'));
  if (candidateParts.length) messages.push(candidateParts.join('；'));
  return messages.join('；') + '。';
}

function formatAgentProcessTip(result) {
  const records = (result.processed || []).flatMap(item => item.applied_records || []);
  return formatAgentFeedback(records, { includeDueDate: true });
}

async function requestLocalAgentProcessing(options = {}) {
  if (!localAgentConnected || localAgentProcessing) return;
  const { inboxEventId = null, updateQuickMessage = false } = options;
  localAgentProcessing = true;
  try {
    const response = await fetch('/agent/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(inboxEventId ? { inbox_event_id: inboxEventId } : {}),
    });
    if (response.ok) {
      const result = await response.json();
      if (updateQuickMessage && result.processed_count > 0) {
        setMsg('quickMsg', formatAgentProcessTip(result));
      }
      return result;
    } else if (response.status === 404) {
      localAgentConnected = false;
      updateAgentBridgeUi();
    }
  } catch (error) {
    console.warn('local agent process failed', error);
  } finally {
    localAgentProcessing = false;
  }
}

async function syncLocalAgentContext(rows) {
  if (!['localhost', '127.0.0.1'].includes(window.location.hostname)) {
    localAgentConnected = false;
    updateAgentBridgeUi();
    return;
  }
  if (!currentUser) return;
  try {
    const { data } = await supabase.auth.getSession();
    const accessToken = data.session?.access_token;
    if (!accessToken) return;
    const response = await fetch('/agent/context', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        supabase_url: SUPABASE_URL,
        publishable_key: SUPABASE_PUBLISHABLE_KEY,
        user_id: currentUser.id,
        access_token: accessToken,
        rows,
      }),
    });
    const result = response.ok ? await response.json() : null;
    localAgentConnected = Boolean(result?.has_access_token);
    updateAgentBridgeUi();
    const rowsForLocalAgent = rows.filter(row => !['failed', 'processing'].includes(row.status));
    if (localAgentConnected && rowsForLocalAgent.length) await requestLocalAgentProcessing({ updateQuickMessage: false });
  } catch (error) {
    localAgentConnected = false;
    updateAgentBridgeUi();
    console.warn('local agent sync failed', error);
  }
}

async function invokeParseInbox(inboxEventId, modelProvider = null) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('当前登录态无效，请重新登录后再试。');
  const body = { inbox_event_id: inboxEventId };
  if (modelProvider) body.model_provider = modelProvider;
  const { data: result, error } = await supabase.functions.invoke('parse-inbox', {
    body,
    headers: { Authorization: `Bearer ${token}` },
  });
  if (error) throw error;
  if (result?.error) throw new Error(result.error);
  return result;
}

function withTimeout(promise, timeoutMs, message) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function getInboxEvent(rowId) {
  const { data, error } = await supabase
    .from('inbox_events')
    .select('*')
    .eq('id', rowId)
    .eq('user_id', currentUser.id)
    .single();
  if (error) throw error;
  return data;
}

function isInboxWriteSuccessful(row) {
  return ['processed', 'needs_review'].includes(row?.status) && Boolean(row?.structured_json?.apply_result?.applied_records?.length || row?.structured_json?.apply_result?.table);
}

function summarizeInboxRow(row) {
  if (!row) return 'Agent 已处理完成。';
  if (isInboxWriteSuccessful(row)) {
    const structuredJson = row.structured_json || {};
    const applyResult = {
      ...(structuredJson.apply_result || {}),
      applied_records: structuredJson.apply_result?.applied_records || structuredJson.applied_records || [],
    };
    return summarizeParseInboxResult({ result: applyResult, parsed: structuredJson });
  }
  if (row.status === 'failed') return `Agent 解析失败：${row.structured_json?.error || '请在缓存记录中重试'}`;
  if (row.status === 'processing') return 'Agent 正在处理，请稍后在缓存记录中查看结果。';
  if (row.status === 'needs_review') return 'Agent 已解析，但需要你稍后在缓存记录里复核。';
  return '已进入缓存记录，等待 Agent 处理。';
}

async function waitForInboxFinalState(rowId, timeoutMs = 3500) {
  const startedAt = Date.now();
  let latestRow = null;
  while (Date.now() - startedAt <= timeoutMs) {
    latestRow = await getInboxEvent(rowId);
    if (['processed', 'needs_review', 'failed'].includes(latestRow.status)) return latestRow;
    await new Promise(resolve => setTimeout(resolve, 350));
  }
  return latestRow || getInboxEvent(rowId);
}

async function processCurrentRowWithLocalAgent(row) {
  if (!localAgentConnected || !row || ['processed', 'needs_review'].includes(row.status)) return row;
  await syncLocalAgentContext([row]);
  await requestLocalAgentProcessing({ inboxEventId: row.id, updateQuickMessage: false });
  return waitForInboxFinalState(row.id, 2000);
}

async function createInventoryInboxEvent(rawText, structuredJson = {}) {
  const { data, error } = await supabase.from('inbox_events').insert({
    user_id: currentUser.id,
    source: structuredJson.source || 'inventory-page',
    raw_text: rawText,
    module_guess: 'inventory',
    related_modules: ['inventory'],
    status: 'pending',
    structured_json: {
      cache_layer: false,
      target_module: 'inventory',
      ...structuredJson,
    },
  }).select('id').single();
  if (error) throw error;
  return data.id;
}

function summarizeParseInboxResult(result) {
  if (result?.skipped) return '这条记录已经处理过。';
  const applyResult = result?.result || {};
  const records = applyResult.applied_records || (applyResult.table ? [applyResult] : []);
  if (!records.length) {
    return applyResult.needs_review ? 'Agent 已解析，但需要你稍后在缓存记录里复核。' : 'Agent 已完成解析。';
  }

  return 'Agent ' + formatAgentFeedback(records, { emptyMessage: 'Agent 已完成解析。' });
}
async function saveQuick() {
  const rawText = $('quickInput').value.trim();
  if (!rawText) return;
  setMsg('quickMsg', '提交中...');
  const moduleGuess = guessModule(rawText);
  const { data, error } = await supabase.from('inbox_events').insert({
    user_id: currentUser.id,
    source: 'web-pwa',
    raw_text: rawText,
    module_guess: moduleGuess,
    related_modules: [moduleGuess],
    status: 'pending',
    structured_json: {
      local_guess: moduleGuess,
      cache_layer: true,
      agent_status: 'waiting_for_agent',
      destination_log: []
    }
  }).select('id').single();
  if (error) {
    return setMsg('quickMsg', error.message);
  }

  $('quickInput').value = '';
  try {
    await invokeParseInbox(data.id);
    const finalRow = await waitForInboxFinalState(data.id);
    setMsg('quickMsg', summarizeInboxRow(finalRow));
  } catch (parseError) {
    console.warn('quick parse failed', parseError);
    try {
      const currentRow = await waitForInboxFinalState(data.id, 800);
      const finalRow = await processCurrentRowWithLocalAgent(currentRow);
      setMsg('quickMsg', summarizeInboxRow(finalRow));
    } catch {
      setMsg('quickMsg', `未接入 Agent 或解析失败，已进入缓存记录：${parseError.message || parseError}`);
    }
  }
  await refreshAll();
}

async function refreshAll() {
  const loaders = [
    ['inbox', loadInbox],
    ['tasks', loadTasks],
    ['inventory', loadInventory],
    ['healthMetrics', loadHealthMetrics],
    ['healthLogs', loadHealthLogs],
    ['lifeSops', loadLifeSops],
    ['finance', loadFinanceRecords],
    ['learning', loadLearningRecords],
    ['relationships', loadRelationships],
    ['decisions', loadDecisions],
    ['reviews', loadReviews],
  ];
  const results = await Promise.allSettled(loaders.map(([, loader]) => loader()));
  results.forEach((result, index) => {
    if (result.status === 'rejected') console.warn(`${loaders[index][0]} load failed`, result.reason);
  });
  await loadModules();
}
async function loadModules() {
  const { data, error } = await supabase
    .from('module_states')
    .select('*')
    .eq('user_id', currentUser.id)
    .order('created_at', { ascending: true });
  if (error) console.warn(error);

  const rows = data?.length ? data : getDefaultModuleStates();
  const orderedModules = [...rows].sort((a, b) => {
    const aIndex = moduleOrder.indexOf(a.module_key);
    const bIndex = moduleOrder.indexOf(b.module_key);
    return (aIndex === -1 ? 999 : aIndex) - (bIndex === -1 ? 999 : bIndex);
  });
  latestModuleStates = orderedModules;
  $('modulesGrid').innerHTML = orderedModules.map(row => `
    <button class="module-card" type="button" data-module-key="${row.module_key}">
      <div class="module-head">
        <div><div class="row-title">${escapeHtml(row.module_name)}</div></div>
        <div class="score">${row.score}/10</div>
      </div>
      <div class="bar"><div class="fill" style="width:${Number(row.score || 0) * 10}%"></div></div>
      <div class="module-attention">
        <span>亟待关注</span>
        <strong>${escapeHtml(getModuleAttention(row))}</strong>
      </div>
      <span class="open-module">进入模块</span>
    </button>
  `).join('');

}
async function loadInbox() {
  const { data, error } = await supabase
    .from('inbox_events')
    .select('*')
    .eq('user_id', currentUser.id)
    .order('created_at', { ascending: false })
    .limit(40);
  if (error) console.warn(error);

  inboxCache = (data || []).filter(row => !isQaTestArtifact(row));
  const cacheRows = inboxCache.filter(row => ['pending', 'needs_review', 'processing', 'failed', 'processed'].includes(row.status));
  renderPendingQueue(cacheRows);
  syncLocalAgentContext(cacheRows.filter(row => !['processed', 'failed', 'processing'].includes(row.status)));
}

function renderPendingQueue(rows) {
  const pendingRows = rows.filter(row => row.status !== 'processed');
  const processedRows = rows.filter(row => row.status === 'processed');
  if ($('pendingCount')) $('pendingCount').textContent = String(pendingRows.length);
  if ($('historyCount')) $('historyCount').textContent = processedRows.length.toLocaleString('zh-CN');
  if ($('cacheList')) $('cacheList').innerHTML = pendingRows.length ? pendingRows.slice(0, 24).map(renderCacheRow).join('') : '';
  if ($('historyList')) $('historyList').innerHTML = processedRows.length ? processedRows.slice(0, 24).map(renderCacheHistoryRow).join('') : '';
  bindCacheHistoryConfirmButtons();
  $('cacheEmpty')?.classList.toggle('is-visible', pendingRows.length === 0);
  $('historyEmpty')?.classList.toggle('is-visible', processedRows.length === 0);
}

function isQaTestArtifact(row) {
  const text = `${row?.raw_text || ''} ${row?.name || ''} ${row?.title || ''} ${row?.shelf_name || ''} ${row?.notes || ''}`;
  return /QA1125RT\d+|QA1125-RT|QA1126LEARN|QA1130P0/i.test(text);
}

function bindCacheHistoryConfirmButtons() {
  document.querySelectorAll('.history-row [data-cache-action="confirm"]').forEach(button => {
    button.onclick = (event) => {
      event.preventDefault();
      event.stopPropagation();
      const rowId = button.closest('[data-cache-id]')?.dataset.cacheId;
      confirmCacheRow(rowId);
    };
  });
}

function renderCacheRow(row) {
  const destination = getDestinationText(row);
  const source = formatCacheSource(row);
  const actions = renderCacheActions(row);
  const errorText = row.structured_json?.error ? `<div class="detail-line"><b>错误</b><span>${escapeHtml(row.structured_json.error)}</span></div>` : '';
  return `
    <article class="cache-row" data-cache-id="${escapeHtml(row.id)}" data-status="${escapeHtml(row.status || '')}">
      <div class="source-cell"><span class="source-name">${escapeHtml(source.name)}</span><span class="source-time">${escapeHtml(source.time)}</span></div>
      <div class="content-cell"><span class="content-title">${escapeHtml(row.raw_text || '未命名记录')}</span><span class="content-note">${escapeHtml(formatInboxStatus(row.status))} · 预判：${escapeHtml(moduleLabel(row.module_guess || 'unknown'))}</span></div>
      <div class="dest-cell">${renderDestinationChips(destination, row)}</div>
      <div class="action-cell">${actions}</div>
      <div class="row-detail"><div class="detail-line"><b>原文</b><span>${escapeHtml(row.raw_text || '')}</span></div><div class="detail-line"><b>去向</b><span>${escapeHtml(destination)}</span></div>${errorText}<div class="correct-input"><input placeholder="例：改成只进入物品库存，不生成任务" /><button type="button" class="voice-icon-btn" data-cache-action="voice" aria-label="语音输入">🎙️</button></div></div>
    </article>`;
}

function renderCacheActions(row) {
  if (row.status === 'processing') return '<button type="button" data-cache-action="open">查看</button>';
  if (row.status === 'failed') return '<button type="button" class="confirm-btn" data-cache-action="retry">重试</button><button type="button" data-cache-action="open">修正</button>';
  if (row.status === 'pending') return '<button type="button" class="confirm-btn" data-cache-action="process">处理</button><button type="button" data-cache-action="open">修正</button>';
  if (row.status === 'needs_review') return '<button type="button" class="confirm-btn" data-cache-action="confirm">确认</button><button type="button" data-cache-action="open">复核</button>';
  return '<button type="button" class="confirm-btn" data-cache-action="confirm">确认</button><button type="button" data-cache-action="open">查看</button>';
}

function renderCacheHistoryRow(row) {
  const destination = getDestinationText(row);
  const rowId = escapeHtml(row.id);
  return `
    <article class="cache-row history-row" data-cache-id="${rowId}" data-status="${escapeHtml(row.status || '')}">
      <div class="source-cell"><span class="source-name">${escapeHtml(formatCacheSource(row).name)}</span><span class="source-time">${new Date(row.created_at).toLocaleString()}</span></div>
      <div class="content-cell"><span class="content-title">${escapeHtml(row.raw_text || '已处理记录')}</span><span class="content-note">${escapeHtml(formatInboxStatus(row.status))}</span></div>
      <div class="dest-cell history-route">${renderDestinationChips(destination, row)}</div>
      <div class="action-cell"><button type="button" class="confirm-btn history-confirm-btn" data-cache-action="confirm">确认清除</button></div>
    </article>`;
}

function renderDestinationChips(destination, row) {
  const modules = Array.isArray(row.related_modules) && row.related_modules.length ? row.related_modules : [row.module_guess].filter(Boolean);
  const chipLabels = modules.length ? modules.map(moduleKey => moduleLabel(moduleKey)) : [destination.replace(/^去处：/, '')];
  if (row.status === 'needs_review') chipLabels.push('待复核');
  if (row.status === 'processing') chipLabels.push('处理中');
  if (row.status === 'failed') chipLabels.push('解析失败');
  return chipLabels.slice(0, 3).map(label => `<span class="dest-chip">${escapeHtml(label)}</span>`).join('');
}

function formatCacheSource(row) {
  const sourceMap = {
    'web-pwa': '首页',
    'inventory-page': '库存页',
    'inventory-page-text': '库存文字',
    'inventory-page-photo': '库存照片',
  };
  return {
    name: sourceMap[row.source] || row.source || '一句话记录',
    time: new Date(row.created_at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }),
  };
}

function getDestinationText(row) {
  const result = row.structured_json?.apply_result;
  if (Array.isArray(result?.applied_records) && result.applied_records.length) {
    const modules = result.applied_records.map(record => moduleLabel(record.module || record.table)).join('、');
    return `去处：${modules}`;
  }
  if (result?.table) return `去处：${result.table}`;
  if (row.status === 'failed') return '去处：Agent 解析失败，可重试或修正';
  if (row.status === 'processed') return '去处：已归档，等待确认清空';
  return '去处：等待 Agent 或手动归类';
}

function formatInboxStatus(status) {
  const statusMap = {
    pending: '待结构化',
    processing: '处理中',
    needs_review: '待复核',
    processed: '已归档',
    failed: '解析失败'
  };
  return statusMap[status] || status || '待结构化';
}

async function clearProcessedCache() {
  const processedIds = inboxCache.filter(row => row.status === 'processed').map(row => row.id);
  if (!processedIds.length) return showCacheToast('没有可清除的已处理记录。');
  const { error } = await supabase
    .from('inbox_events')
    .update({ status: 'archived_cache' })
    .in('id', processedIds)
    .eq('user_id', currentUser.id);
  if (error) {
    return showCacheToast(error.message);
  }
  showCacheToast(`已清除 ${processedIds.length} 条已处理记录。`);
  await refreshAll();
}

function showCacheToast(message) {
  const node = $('cacheToast');
  if (!node) return setMsg('quickMsg', message);
  node.textContent = message || '';
  node.classList.toggle('is-visible', Boolean(message));
  if (messageTimers.cacheToast) clearTimeout(messageTimers.cacheToast);
  if (message) {
    messageTimers.cacheToast = setTimeout(() => node.classList.remove('is-visible'), 2400);
  }
}

async function confirmCacheRow(rowId) {
  const row = inboxCache.find(item => item.id === rowId) || await getInboxEvent(rowId).catch(() => null);
  if (!row) return showCacheToast('没有找到这条缓存记录。');
  if (!['processed', 'needs_review'].includes(row.status)) {
    return showCacheToast('这条还没有可确认的结构化结果，请先处理或重试。');
  }
  const { error } = await supabase
    .from('inbox_events')
    .update({ status: 'archived_cache' })
    .eq('id', rowId)
    .eq('user_id', currentUser.id);
  if (error) return showCacheToast(error.message);
  showCacheToast(row.status === 'needs_review' ? '已确认复核结果并清除。' : '已确认并清除这条已处理记录。');
  await refreshAll();
}

async function processCacheRow(rowId) {
  const row = inboxCache.find(item => item.id === rowId);
  if (!row) return showCacheToast('没有找到这条缓存记录。');
  showCacheToast(row.status === 'failed' ? '正在重试 Agent 解析...' : '正在交给 Agent 处理...');
  try {
    await invokeParseInbox(rowId);
    const finalRow = await waitForInboxFinalState(rowId);
    showCacheToast(summarizeInboxRow(finalRow));
  } catch (error) {
    console.warn('cache process failed', error);
    try {
      const currentRow = await waitForInboxFinalState(rowId, 800);
      const finalRow = ['pending', 'failed'].includes(row.status) ? await processCurrentRowWithLocalAgent(currentRow) : currentRow;
      showCacheToast(summarizeInboxRow(finalRow));
    } catch {
      showCacheToast(`Agent 解析失败：${error.message || error}`);
    }
  }
  await refreshAll();
}

function handleCacheAction(event) {
  const action = event.target.closest?.('[data-cache-action]');
  if (!action) return;
  const cacheRow = action.closest('[data-cache-id]');
  const rowId = cacheRow?.dataset.cacheId;
  if (action.dataset.cacheAction === 'open') {
    cacheRow?.classList.toggle('is-open');
    return;
  }
  if (action.dataset.cacheAction === 'confirm') {
    confirmCacheRow(rowId);
    return;
  }
  if (['process', 'retry'].includes(action.dataset.cacheAction)) {
    processCacheRow(rowId);
    return;
  }
  if (action.dataset.cacheAction === 'voice') {
    const input = action.closest('.correct-input')?.querySelector('input');
    if (!input) return;
    input.focus();
    showCacheToast('语音修正入口已准备好，当前先支持文字修正。');
  }
}

window.confirmCacheRowById = confirmCacheRow;

function handleCacheHashAction() {
  const hash = window.location.hash || '';
  if (!hash.startsWith('#clear-cache-')) return;
  const rowId = decodeURIComponent(hash.replace('#clear-cache-', ''));
  if (!rowId) return;
  confirmCacheRow(rowId).finally(() => {
    if (window.location.hash.startsWith('#clear-cache-')) {
      history.replaceState(null, '', `${window.location.pathname}${window.location.search}#cache`);
    }
  });
}

async function loadTasks() {
  const { data, error } = await supabase
    .from('tasks')
    .select('*')
    .eq('user_id', currentUser.id)
    .order('due_date', { ascending: true })
    .limit(100);
  if (error) console.warn(error);

  latestTasks = data || [];
  const activeTasks = latestTasks.filter(row => row.status !== 'done');
  latestActiveTasks = activeTasks;
  const todayTasks = activeTasks.filter(isDueToday).sort(compareTaskCreatedAt);
  renderTodayCoreTask(todayTasks);
}

function getModuleAttention(moduleState) {
  const attentionMap = {
    tasks: getTaskAttention,
    health: getHealthAttention,
    learning: getLearningAttention,
    life_sop: getLifeSopAttention,
    inventory: getInventoryAttention,
    finance: getFinanceAttention,
    relationships: getRelationshipAttention,
    reviews: getReviewAttention,
    decisions: getDecisionAttention
  };
  const resolver = attentionMap[moduleState.module_key];
  return resolver ? resolver(moduleState) : getFallbackAttention(moduleState);
}

function getTaskAttention() {
  const todayCount = latestActiveTasks.filter(isDueToday).length;
  if (todayCount) return `今天有 ${todayCount} 个任务 deadline`;

  const overdueCount = latestActiveTasks.filter(task => task.due_date && daysUntil(task.due_date) < 0).length;
  if (overdueCount) return `${overdueCount} 个任务已超期，建议先减压处理`;

  const upcoming = latestActiveTasks
    .filter(task => task.due_date && daysUntil(task.due_date) >= 0 && daysUntil(task.due_date) <= 7)
    .sort((a, b) => daysUntil(a.due_date) - daysUntil(b.due_date));
  if (upcoming.length) return `${upcoming[0].title} 还有 ${daysUntil(upcoming[0].due_date)} days`;

  return '暂无今日 deadline，保持低压推进';
}

function getInventoryAttention() {
  const expiring = getInventoryExpiryAlerts(30);
  if (expiring.length) {
    const first = expiring[0];
    return `${first.name} 还有 ${first.days} days 过期`;
  }
  if (latestInventoryCount) return `有 ${latestInventoryCount} 类库存，暂无近30天过期提醒`;
  return '库存货架已准备好，等待第一批物品记录';
}

function getHealthAttention(moduleState) {
  const abnormal = latestHealthLogs.find(row => /异常|尿蛋白|蛋白\+|疼|痛|熬夜|失眠|疲惫|高压|低|高|炎|过敏|不适|风险/.test(row.summary || ''));
  if (abnormal) return explainHealthSignal(abnormal.summary);
  if (latestHealthLogs[0]) return `最近记录：${latestHealthLogs[0].summary}`;
  return getFallbackAttention(moduleState, '暂无异常指标，先保持睡眠和补剂节奏');
}

function explainHealthSignal(summary) {
  const text = String(summary || '');
  const rules = [
    [/尿蛋白|蛋白\+/, '尿蛋白异常：注意尿路感染、运动后波动或肾脏压力，建议复查尿常规'],
    [/尿酸/, '尿酸异常：注意饮水、嘌呤摄入和关节疼痛信号'],
    [/血糖|糖化|HbA1c/i, '血糖指标异常：关注餐后血糖、睡眠压力和碳水节奏'],
    [/甘油三酯|胆固醇|低密度|LDL/i, '血脂指标异常：关注饮食油脂、运动和复查时间'],
    [/维生素D|维D|25-OH/i, '维D偏低：关注补剂剂量、日照和复查节奏'],
    [/铁蛋白|贫血|血红蛋白/, '铁相关指标异常：关注疲劳、经期和补铁节奏'],
    [/肝|ALT|AST/i, '肝功能信号异常：关注熬夜、饮酒、药物和复查'],
    [/肾|肌酐|尿素/, '肾功能信号异常：关注饮水、用药和复查']
  ];
  const matched = rules.find(([pattern]) => pattern.test(text));
  return matched ? matched[1] : `关注：${text}`;
}

function isHealthReviewLog(row) {
  return row?.structured_json?.health_section === 'review' || String(row?.log_type || '').toLowerCase() === 'review';
}

function getLearningAttention(moduleState) {
  const task = getUpcomingModuleTask('learning');
  if (task) return task;
  return getFallbackAttention(moduleState, '学习进度待接入；后续关注中断 days 与 delay');
}

function getLifeSopAttention(moduleState) {
  const task = getUpcomingModuleTask('life_sop');
  if (task) return task;
  return getFallbackAttention(moduleState, '近期流程、旅行、购物价格提醒待接入');
}

function getFinanceAttention(moduleState) {
  const task = getUpcomingModuleTask('finance');
  if (task) return task;
  return getFallbackAttention(moduleState, '预算预实对比待接入；关注超期与结余');
}

function getRelationshipAttention(moduleState) {
  const task = getUpcomingModuleTask('relationships');
  if (task) return task;
  return getFallbackAttention(moduleState, '纪念日、宠物疫苗和边界事项待接入');
}

function getReviewAttention(moduleState) {
  const task = getUpcomingModuleTask('reviews');
  if (task) return task;
  return getFallbackAttention(moduleState, '复盘关键词待生成；关注高压与减负信号');
}

function getDecisionAttention(moduleState) {
  const task = getUpcomingModuleTask('decisions');
  if (task) return task;
  return getFallbackAttention(moduleState, '决策复盘和预演待接入；保留关键提醒');
}

function getUpcomingModuleTask(moduleKey) {
  const moduleTasks = latestActiveTasks
    .filter(task => task.module_key === moduleKey && task.due_date)
    .sort((a, b) => daysUntil(a.due_date) - daysUntil(b.due_date));
  if (!moduleTasks.length) return '';
  const first = moduleTasks[0];
  const days = daysUntil(first.due_date);
  if (days < 0) return `${first.title} 已超期 ${Math.abs(days)} days`;
  if (days === 0) return `${first.title} 今天要处理`;
  return `${first.title} 还有 ${days} days`;
}

function getFallbackAttention(moduleState, defaultText = '暂无亟待关注事项') {
  return moduleState.risk_summary || moduleState.current_focus || defaultText;
}

function getInventoryExpiryAlerts(windowDays) {
  return latestInventoryItems.flatMap(item => (item.inventory_batches || [])
    .filter(batch => batch.expiry_date)
    .map(batch => ({
      name: item.name,
      days: daysUntil(batch.expiry_date),
      quantity: Number(batch.quantity || 0),
      unit: item.unit || batch.unit || ''
    }))
  ).filter(alert => alert.days >= 0 && alert.days <= windowDays)
    .sort((a, b) => a.days - b.days);
}

function renderTodayCoreTask(tasks) {
  $('todaySection').classList.toggle('hidden', !tasks.length);
  latestTodayTasks = tasks;
  if (!tasks.length) {
    $('todayCoreTask').innerHTML = '';
    todayTaskIndex = 0;
    return;
  }

  if (todayTaskIndex >= tasks.length) todayTaskIndex = 0;
  $('todayCoreTask').innerHTML = `
    <div class="task-deck ${tasks.length > 1 ? 'is-shuffleable' : ''} ${todayTaskSettling ? 'is-settling' : ''}" role="button" tabindex="0" aria-label="今天任务纸牌，点击切换下一张">
      ${tasks.map((task, index) => renderTodayTaskSlip(task, index, tasks.length)).join('')}
    </div>
    ${tasks.length > 1 ? `<div class="core-more">点击今日任务区任意位置，立刻切换下一张 · 第 ${todayTaskIndex + 1} / ${tasks.length} 张</div>` : ''}
  `;
}

function renderTodayTaskSlip(task, index, total) {
  return `
    <div class="task-slip ${getTodayTaskSlipClass(index, total)}" data-task-id="${task.id}" aria-hidden="${index !== todayTaskIndex}">
      <label class="task-check">
        <input type="checkbox" data-task-toggle="${task.id}" />
        <span></span>
      </label>
      <div class="task-paper-main">
        <div class="task-editable-copy" data-task-action="edit" data-task-id="${task.id}" title="点击编辑标题和描述">
          <strong>${escapeHtml(task.title)}</strong>
          <p>${escapeHtml(task.next_action || '说明：这是今天优先级最高、需要先完成的核心事。')}</p>
        </div>
        <div class="task-paper-meta">
          <span class="task-due-chip ${getDueDateClass(task)}" data-task-action="edit-due" data-task-id="${task.id}" title="点击修改截止日期">${task.due_date || '无截止日期'}${task.due_date ? `<button type="button" class="due-clear" data-task-action="clear-due" data-task-id="${task.id}" title="清除截止日期">×</button>` : ''}</span>
        </div>
      </div>
      <button type="button" class="task-delete-icon" data-task-action="delete" data-task-id="${task.id}" title="删除任务">×</button>
    </div>
  `;
}

function getTodayTaskSlipClass(index, total) {
  if (index === todayTaskIndex) return 'is-active';
  if (index === (todayTaskIndex + 1) % total) return 'is-behind-one';
  if (index === (todayTaskIndex + 2) % total) return 'is-behind-two';
  return 'is-behind-many';
}

function cycleTodayTask() {
  if (latestTodayTasks.length <= 1) return;
  if (todayTaskSettleTimer) clearTimeout(todayTaskSettleTimer);
  todayTaskIndex = (todayTaskIndex + 1) % latestTodayTasks.length;
  todayTaskSettling = true;
  renderTodayCoreTask(latestTodayTasks);
  todayTaskSettleTimer = setTimeout(() => {
    todayTaskSettling = false;
    $('todayCoreTask')?.querySelector('.task-deck')?.classList.remove('is-settling');
  }, TASK_SETTLE_MS);
}

function handleTaskDeckPointer(event) {
  const todaySection = event.target.closest?.('#todaySection');
  if (!todaySection || $('todaySection')?.classList.contains('hidden')) return;
  if (event.target.closest?.('[data-task-action], .is-inline-editing, .task-check, .due-clear')) return;
  event.preventDefault();
  cycleTodayTask();
}

function handleTaskDeckKeydown(event) {
  if (!['Enter', ' '].includes(event.key)) return;
  const deck = event.target.closest?.('.task-deck');
  if (!deck || !$('todayCoreTask')?.contains(deck)) return;
  event.preventDefault();
  cycleTodayTask();
}

function handleTaskCreateKeydown(event) {
  const field = event.target.closest?.('[data-task-create-field]');
  if (!field) return;
  const isAgentEnter = field.dataset.taskCreateField === 'agent_text' && event.key === 'Enter';
  const isTitleEnter = field.dataset.taskCreateField === 'title' && event.key === 'Enter';
  const isDescSubmit = field.dataset.taskCreateField === 'next_action' && event.key === 'Enter' && (event.ctrlKey || event.metaKey);
  if (!isAgentEnter && !isTitleEnter && !isDescSubmit) return;
  event.preventDefault();
  createTaskFromModule();
}

function handleTaskPageFilter(event) {
  const filterButton = event.target.closest?.('[data-task-focus]');
  if (filterButton) {
    event.preventDefault();
    focusTaskGroup(filterButton.dataset.taskFocus);
    return;
  }
  const panelButton = event.target.closest?.('[data-done-panel-button]');
  if (panelButton) {
    event.preventDefault();
    switchDonePanel(panelButton.dataset.donePanelButton);
    return;
  }
  const monthButton = event.target.closest?.('[data-done-month]');
  if (monthButton) {
    event.preventDefault();
    setDoneFilter('month', monthButton.dataset.doneMonth || 'all');
    return;
  }
  const flowButton = event.target.closest?.('[data-done-flow]');
  if (flowButton) {
    event.preventDefault();
    setDoneFilter('flow', flowButton.dataset.doneFlow || 'all');
  }
}

function handleDoneSearchInput(event) {
  const input = event.target.closest?.('[data-done-search]');
  if (!input) return;
  setDoneFilter('keyword', input.value || '');
}

function compareTaskCreatedAt(a, b) {
  return new Date(a.created_at || 0) - new Date(b.created_at || 0);
}

function openModulePage(moduleKey) {
  const moduleState = latestModuleStates.find(row => row.module_key === moduleKey);
  if (!moduleState) return;

  $('modulePageEyebrow').textContent = 'Personal SOP / Module';
  $('modulePageTitle').textContent = moduleState.module_name;
  const modulePageHint = $('modulePageHint');
  const currentFocus = moduleState.current_focus || '';
  modulePageHint.textContent = currentFocus;
  modulePageHint.classList.toggle('hidden', !currentFocus);
  $('modulePageBody').innerHTML = renderModuleBody(moduleState);
  showPage('modulePage');
}

function renderModuleBody(moduleState) {
  if (moduleState.module_key === 'tasks') {
    return renderTasksModule();
  }

  if (moduleState.module_key === 'inventory') {
    return renderInventoryModule(latestInventoryItems);
  }

  if (moduleState.module_key === 'health') {
    return renderHealthModule();
  }

  if (moduleState.module_key === 'life_sop') {
    return latestLifeSops.length ? `<div class="module-page-list">${latestLifeSops.map(renderLifeSopRow).join('')}</div>` : '<div class="module-empty">生活 SOP 模块已准备好。当前没有 SOP 记录。</div>';
  }

  if (moduleState.module_key === 'finance') {
    return latestFinanceRecords.length ? `<div class="module-page-list">${latestFinanceRecords.map(renderFinanceRow).join('')}</div>` : '<div class="module-empty">财务管理模块已准备好。当前没有财务记录。</div>';
  }

  if (moduleState.module_key === 'learning') {
    return renderLearningModule();
  }

  if (moduleState.module_key === 'relationships') {
    return latestRelationships.length ? `<div class="module-page-list">${latestRelationships.map(renderRelationshipRow).join('')}</div>` : '<div class="module-empty">关系维护模块已准备好。当前没有关系记录。</div>';
  }

  if (moduleState.module_key === 'decisions') {
    return latestDecisions.length ? `<div class="module-page-list">${latestDecisions.map(renderDecisionRow).join('')}</div>` : '<div class="module-empty">决策记录模块已准备好。当前没有决策记录。</div>';
  }

  if (moduleState.module_key === 'reviews') {
    return latestReviews.length ? `<div class="module-page-list">${latestReviews.map(renderReviewRow).join('')}</div>` : '<div class="module-empty">复盘系统模块已准备好。当前没有复盘记录。</div>';
  }

  return `
    <div class="module-placeholder">
      <strong>${escapeHtml(moduleState.module_name)}</strong>
    </div>
  `;
}

function renderLearningModule(view = 'home', options = {}) {
  const groups = buildLearningAssetGroups(latestKnowledgeCards);
  const selectedGroup = options.group || groups[0]?.key || 'all';
  const selectedDiaryId = options.diaryId || '';
  const viewMap = {
    home: renderLearningHome(groups),
    diary: renderLearningDiaryList(),
    diaryDetail: renderLearningDiaryDetail(selectedDiaryId),
    assets: renderLearningAssets(groups),
    folder: renderLearningFolder(selectedGroup, groups),
  };
  return `<section class="learning-system" data-learning-view="${escapeHtml(view)}" data-learning-group="${escapeHtml(selectedGroup)}">${viewMap[view] || viewMap.home}</section>`;
}

function renderLearningHome(groups) {
  const firstGroup = groups[0] || createEmptyLearningAssetGroup();
  const skillTags = buildLearningHomeTags(groups);
  return `
    <section class="learning-home">
      <section class="paper-card learning-hero-card">
        <div class="section-head">
          <div><p class="eyebrow">Learning System</p><h2>学习系统</h2></div>
          <button type="button" class="ghost" data-learning-action="view" data-learning-view-target="assets">进入资产库</button>
        </div>
        <div class="learning-quick-input">
          <textarea data-learning-quick-input rows="3" placeholder="记录学习进度、阅读收获、资产想法：例：今天读《原则》第三章，想沉淀成决策模板"></textarea>
          <button type="button" class="voice-icon-btn learning-voice-btn" data-learning-action="voice-quick" aria-label="语音输入" title="语音输入">🎙️</button>
          <button type="button" data-learning-action="quick-save">记录</button>
        </div>
        <p class="learning-msg" data-learning-msg></p>
      </section>
      <section class="learning-quadrants" aria-label="学习系统四象限">
        <article class="learning-quad">
          <div class="learning-quad-head"><h3>学习进度</h3><span>📈</span></div>
          ${renderLearningTimeline(buildLearningProgressItems(), '还没有学习进度。')}
        </article>
        <article class="learning-quad">
          <div class="learning-quad-head"><h3>阅读记录</h3><span>📚</span></div>
          ${renderLearningTimeline(buildReadingTimelineItems(), '还没有阅读记录。')}
        </article>
        <article class="learning-quad">
          <div class="learning-quad-head"><h3>资产库</h3><span>🗂️</span></div>
          <div class="learning-asset-summary">
            <div class="learning-asset-line is-focused" data-learning-home-summary data-asset-group="${escapeHtml(firstGroup.key)}"><strong>${escapeHtml(firstGroup.label)}</strong><span>${escapeHtml(summarizeLearningAssetGroup(firstGroup))}</span></div>
            <div class="learning-asset-line" data-learning-home-related><strong>关联资产总结</strong><span>${escapeHtml(summarizeRelatedLearningAssets(firstGroup))}</span></div>
            <div class="learning-asset-focus"><strong data-learning-home-focus-name>${escapeHtml(firstGroup.label)}</strong><span data-learning-home-focus-meta>${getLearningAssetFiles(firstGroup.items).length} 个文件</span></div>
            <div class="learning-asset-cloud">${skillTags.map(renderLearningHomeTag).join('')}</div>
          </div>
          <div class="learning-home-asset-actions"><button type="button" class="quiet-link" data-learning-action="view" data-learning-view-target="folder" data-learning-focus-open data-learning-group="${escapeHtml(firstGroup.key)}">打开当前资产文件夹</button><button type="button" class="text-button" data-learning-action="view" data-learning-view-target="assets">查看完整资产库</button></div>
        </article>
        <article class="learning-quad">
          <div class="learning-quad-head"><h3>学习复盘</h3><button type="button" data-learning-action="refresh-review" title="重新生成">↻</button></div>
          <div class="learning-review-card">${renderLearningReviewSummary()}</div>
          <button type="button" class="quiet-link" data-learning-action="view" data-learning-view-target="diary">私密日记</button>
        </article>
      </section>
    </section>`;
}

function renderLearningTimeline(items, emptyText) {
  if (!items.length) return `<div class="learning-empty-inline">${escapeHtml(emptyText)}</div>`;
  return `<div class="learning-timeline">${items.slice(0, 5).map(item => `
    <div class="learning-time-item"><span class="learning-time-date">${escapeHtml(item.date)}</span><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.note)}</p></div>
  `).join('')}</div>`;
}

function buildLearningProgressItems() {
  const cards = latestKnowledgeCards
    .filter(card => !isLearningDiary(card) && !isLearningAssetOnly(card))
    .map(card => ({
      date: formatLearningShortDate(card.created_at || card.updated_at),
      title: card.title || humanizeEnumText(card.card_type || '学习记录'),
      note: compactLearningText(card.content || card.source || '学习事项已记录'),
      time: card.created_at || card.updated_at,
    }));
  return cards.sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0));
}

function buildReadingTimelineItems() {
  return latestReadingRecords
    .map(row => ({
      date: formatLearningShortDate(row.read_at || row.created_at),
      title: row.book_title || '未命名读物',
      note: compactLearningText(row.highlight || row.note || row.progress || '阅读记录已保存'),
      time: row.read_at || row.created_at,
    }))
    .sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0));
}

function renderLearningHomeTag(tag, index) {
  if (tag.more) return `<span class="learning-asset-tag learning-asset-more">+ ${tag.more} 类</span>`;
  return `<button type="button" class="learning-asset-tag ${index === 0 ? 'is-active' : ''}" data-learning-action="focus-asset" data-learning-group="${escapeHtml(tag.key)}" data-asset-name="${escapeHtml(tag.label)}" data-asset-summary="${escapeHtml(tag.summary)}" data-asset-related="${escapeHtml(tag.related)}" data-asset-meta="${escapeHtml(tag.meta)}">${escapeHtml(tag.label)}</button>`;
}

function buildLearningHomeTags(groups) {
  const representative = groups.slice(0, 6).map(group => ({
    key: group.key,
    label: group.label,
    summary: summarizeLearningAssetGroup(group),
    related: summarizeRelatedLearningAssets(group),
    meta: `${getLearningAssetFiles(group.items).length} 个文件`,
  }));
  const hiddenCount = Math.max(0, groups.length - representative.length);
  if (hiddenCount) representative.push({ more: hiddenCount });
  return representative;
}

function focusLearningHomeAsset(trigger) {
  const system = document.querySelector('.learning-system');
  if (!system || !trigger) return;
  const groupKey = trigger.dataset.learningGroup || '';
  system.dataset.learningGroup = groupKey;
  system.querySelectorAll('.learning-asset-tag[data-learning-action="focus-asset"]').forEach(tag => tag.classList.toggle('is-active', tag === trigger));
  const summaryLine = system.querySelector('[data-learning-home-summary]');
  const relatedLine = system.querySelector('[data-learning-home-related]');
  const focusName = system.querySelector('[data-learning-home-focus-name]');
  const focusMeta = system.querySelector('[data-learning-home-focus-meta]');
  const openButton = system.querySelector('[data-learning-focus-open]');
  if (summaryLine) {
    summaryLine.dataset.assetGroup = groupKey;
    const title = summaryLine.querySelector('strong');
    const text = summaryLine.querySelector('span');
    if (title) title.textContent = trigger.dataset.assetName || '';
    if (text) text.textContent = trigger.dataset.assetSummary || '';
  }
  if (relatedLine) {
    const text = relatedLine.querySelector('span');
    if (text) text.textContent = trigger.dataset.assetRelated || '';
  }
  if (focusName) focusName.textContent = trigger.dataset.assetName || '';
  if (focusMeta) focusMeta.textContent = trigger.dataset.assetMeta || '';
  if (openButton) openButton.dataset.learningGroup = groupKey;
}

function renderLearningReviewSummary() {
  const progress = buildLearningProgressItems();
  const reading = buildReadingTimelineItems();
  const diaries = getLearningDiaries();
  const assets = getLearningAssetCards(latestKnowledgeCards);
  const points = [];
  if (progress[0]) points.push(`最近学习重点：${progress[0].title}。`);
  if (reading[0]) points.push(`最近阅读收获：${reading[0].title}，${reading[0].note}`);
  if (assets.length) points.push(`资产库已沉淀 ${assets.length} 个资产，可优先复用高频能力。`);
  if (diaries.length) points.push('日记摘要参与复盘，但原文保持私密。');
  if (!points.length) points.push('先记录一条学习或阅读内容，复盘会随数据逐步生成。');
  return points.slice(0, 4).map(point => `<p>${escapeHtml(point)}</p>`).join('');
}

function renderLearningDiaryList() {
  const diaries = getLearningDiaries();
  return `
    <section class="diary-workspace learning-diary-page">
      <section class="paper-card diary-editor-card">
        <div class="section-head"><div><p class="eyebrow">Private Diary</p><h2>写日记</h2></div><button type="button" class="ghost" data-learning-action="view" data-learning-view-target="home">返回学习首页</button></div>
        <input class="diary-title-input" data-learning-diary-title placeholder="日记标题" aria-label="日记标题" />
        <div class="rich-toolbar" aria-label="日记格式工具栏">
          <button type="button" class="rich-tool" data-learning-format="bold">B</button><button type="button" class="rich-tool" data-learning-format="h2">H2</button><button type="button" class="rich-tool" data-learning-format="list">• 列表</button><button type="button" class="rich-tool" data-learning-format="check">☑</button><button type="button" class="rich-tool" data-learning-format="quote">引用</button><button type="button" class="rich-tool" data-learning-format="line">—</button>
        </div>
        <div class="rich-editor" data-learning-diary-body contenteditable="true" aria-label="日记正文编辑器"><h3>今天的学习状态</h3><p><br></p></div>
        <div class="diary-save-row"><span class="mini-chip">${escapeHtml(new Date().toLocaleString('zh-CN', { hour12: false }))}</span><button type="button" data-learning-action="save-diary">保存</button></div>
        <p class="learning-msg" data-learning-msg></p>
      </section>
      <section class="paper-card learning-diary-history-card">
        <div class="section-head"><div><p class="eyebrow">History</p><h2>历史日记</h2></div></div>
        <div class="diary-list learning-diary-list">${diaries.length ? diaries.map(renderLearningDiaryRow).join('') : '<div class="learning-empty-inline">还没有日记。</div>'}</div>
      </section>
    </section>`;
}

function renderLearningDiaryRow(row) {
  return `<article class="diary-row"><div><strong>${escapeHtml(formatLearningDate(row.created_at))}</strong><span class="row-meta">${escapeHtml(row.title || '未命名日记')}</span></div><button type="button" data-learning-action="view-diary" data-learning-diary-id="${escapeHtml(row.id)}">查看原文</button></article>`;
}

function renderLearningDiaryDetail(diaryId) {
  const diary = getLearningDiaries().find(row => row.id === diaryId) || getLearningDiaries()[0];
  if (!diary) return renderLearningDiaryList();
  return `<section class="paper-card learning-diary-detail">
    <div class="section-head"><div><p class="eyebrow">Diary Original</p><h2>${escapeHtml(diary.title || '未命名日记')}</h2></div><button type="button" class="ghost" data-learning-action="view" data-learning-view-target="diary">返回</button></div>
    <div class="learning-diary-body">${sanitizeLearningDiaryHtml(diary.content || '')}</div>
    <div class="learning-related"><span>${escapeHtml(formatLearningDate(diary.created_at))}</span><span>私密日记</span></div>
  </section>`;
}

function renderLearningAssets(groups) {
  const rootGroups = groups.filter(group => !group.parentKey);
  return `<section class="paper-card learning-assets-page">
    <div class="section-head">
      <div><p class="eyebrow">Learning Assets</p><h2>资产库</h2></div>
      <div class="learning-asset-toolbar">${renderLearningUploadLabel('上传')}<button type="button" data-learning-action="new-folder">新建</button><button type="button" class="download" data-learning-action="download-current">下载</button><button type="button" class="ghost" data-learning-action="view" data-learning-view-target="home">返回</button></div>
    </div>
    ${renderLearningFolderComposer()}
    <span class="learning-path">当前目录：<b>全部资产</b></span>
    <div class="learning-full-tags">${rootGroups.map(group => `<button type="button" class="learning-asset-tag" data-learning-action="view" data-learning-view-target="folder" data-learning-group="${escapeHtml(group.key)}">${escapeHtml(group.label)} · ${getLearningAssetFiles(group.items).length}</button>`).join('') || '<span class="learning-empty-inline">暂无资产标签</span>'}</div>
    <div class="learning-folder-grid">${rootGroups.length ? rootGroups.map(renderLearningFolderCard).join('') : '<div class="learning-empty-inline">资产库已准备好，可以先上传文件或新建文件夹。</div>'}</div>
    <p class="learning-msg" data-learning-msg></p>
  </section>`;
}

function renderLearningFolderCard(group) {
  const fileCount = getLearningAssetFiles(group.items).length;
  const folderHint = group.parentKey ? '子文件夹' : '文件夹';
  return `<button type="button" class="learning-folder-card" data-learning-action="view" data-learning-view-target="folder" data-learning-group="${escapeHtml(group.key)}"><span>📁</span><strong>${escapeHtml(group.label)}</strong><small>${escapeHtml(summarizeLearningAssetGroup(group))} · ${fileCount} 个文件 · ${folderHint}</small></button>`;
}

function renderLearningFolder(groupKey, groups) {
  const group = groups.find(item => item.key === groupKey) || groups[0] || createEmptyLearningAssetGroup();
  const files = getLearningAssetFiles(group.items);
  const childFolders = getLearningAssetFolders(group.items).filter(item => getLearningAssetFolderMeta(item).parent_key === group.key);
  const rows = [
    ...childFolders.map(renderLearningSubfolderRow),
    ...files.map(item => renderLearningAssetRow(item, group)),
  ];
  return `<section class="paper-card learning-assets-page" data-current-learning-folder="${escapeHtml(group.key)}">
    <div class="section-head">
      <div><p class="eyebrow">Folder</p><h2>${escapeHtml(group.label)}</h2></div>
      <div class="learning-asset-toolbar">${renderLearningUploadLabel('上传', group.key)}<button type="button" data-learning-action="new-folder">新建</button><button type="button" class="download" data-learning-action="download-current">下载</button><button type="button" class="ghost" data-learning-action="view" data-learning-view-target="assets">返回资产库</button></div>
    </div>
    ${renderLearningFolderComposer(group.key)}
    <span class="learning-path">全部资产 / <b>${escapeHtml((group.pathLabels || [group.label]).join(' / '))}</b></span>
    <div class="learning-related-summary"><strong>关联资产总结</strong><p>${escapeHtml(summarizeRelatedLearningAssets(group))}</p></div>
    <div class="learning-file-list">${rows.length ? rows.join('') : '<div class="learning-empty-inline">文件夹已创建，当前还没有文件资产。</div>'}</div>
    <p class="learning-msg" data-learning-msg></p>
  </section>`;
}



function renderLearningFolderComposer(groupKey = '') {
  return `<div class="learning-folder-composer hidden" data-learning-folder-composer data-learning-group="${escapeHtml(groupKey)}">
    <input data-learning-folder-name placeholder="输入文件夹名称，Enter 保存" aria-label="新建资产文件夹名称" />
    <button type="button" data-learning-action="create-folder-inline">保存</button>
    <button type="button" class="ghost" data-learning-action="cancel-folder-inline">取消</button>
  </div>`;
}

function renderLearningUploadLabel(label, groupKey = '') {
  return `<label class="learning-upload-btn">${escapeHtml(label)}<input class="hidden" type="file" multiple data-learning-upload data-learning-group="${escapeHtml(groupKey)}" /></label>`;
}

function renderLearningAssetRow(item) {
  const meta = parseLearningAssetMeta(item);
  return `<article class="learning-row"><div><strong>${escapeHtml(item.title || '未命名资产')}</strong><span>${escapeHtml([meta.type || humanizeEnumText(item.card_type || '资产'), formatLearningDate(item.created_at), meta.size].filter(Boolean).join(' · '))}</span></div><button type="button" class="download" data-learning-action="download-asset" data-learning-asset-id="${escapeHtml(item.id)}">下载</button></article>`;
}

function renderLearningSubfolderRow(item) {
  const meta = getLearningAssetFolderMeta(item);
  const folderKey = meta.folder_key || normalizeLearningGroupKey(item.title || meta.folder || '未命名文件夹');
  const folderName = meta.folder || item.title || '未命名文件夹';
  return `<button type="button" class="learning-row learning-subfolder-row" data-learning-action="view" data-learning-view-target="folder" data-learning-group="${escapeHtml(folderKey)}"><div><strong>📁 ${escapeHtml(folderName)}</strong><span>当前目录下的子文件夹</span></div><span class="download">打开</span></button>`;
}

function getLearningDiaries() {
  return latestKnowledgeCards.filter(isLearningDiary).sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
}

function isLearningDiary(card) {
  return card?.card_type === 'learning_diary' || card?.source === 'learning_diary';
}

function isLearningAssetOnly(card) {
  return ['learning_asset', 'learning_asset_folder'].includes(card?.card_type) || card?.source === 'learning_asset';
}

function isLearningAssetFolder(card) {
  return card?.card_type === 'learning_asset_folder';
}

function getLearningAssetFiles(cards) {
  return (cards || []).filter(card => isLearningAssetOnly(card) && !isLearningAssetFolder(card));
}

function getLearningAssetFolders(cards) {
  return (cards || []).filter(isLearningAssetFolder);
}

function getLearningAssetCards(cards) {
  return cards.filter(isLearningAssetOnly);
}

function getLearningAssetFolderMeta(card) {
  const meta = parseLearningAssetMeta(card);
  return {
    ...meta,
    folder: meta.folder || card?.title || '未命名文件夹',
    folder_key: meta.folder_key || normalizeLearningGroupKey(meta.folder || card?.title || '未命名文件夹'),
    parent_key: meta.parent_key || '',
    parent_label: meta.parent_label || '',
    path_labels: Array.isArray(meta.path_labels) && meta.path_labels.length ? meta.path_labels : [meta.folder || card?.title || '未命名文件夹'],
  };
}

function ensureLearningAssetGroup(groups, key, label, extra) {
  extra = extra || {};
  const safeKey = key || normalizeLearningGroupKey(label || '未命名文件夹');
  if (!groups.has(safeKey)) groups.set(safeKey, { key: safeKey, label: label || humanizeLearningGroupKey(safeKey), items: [], parentKey: extra.parentKey || '', parentLabel: extra.parentLabel || '', pathLabels: extra.pathLabels || [label || humanizeLearningGroupKey(safeKey)] });
  const group = groups.get(safeKey);
  if (extra.parentKey !== undefined) group.parentKey = extra.parentKey;
  if (extra.parentLabel !== undefined) group.parentLabel = extra.parentLabel;
  if (extra.pathLabels) group.pathLabels = extra.pathLabels;
  return group;
}

function pushLearningGroupItem(group, card) {
  if (!group.items.some(item => item.id === card.id)) group.items.push(card);
}

function buildLearningAssetGroups(cards) {
  const assets = getLearningAssetCards(cards);
  const groups = new Map();
  assets.forEach(card => {
    if (isLearningAssetFolder(card)) {
      const meta = getLearningAssetFolderMeta(card);
      const group = ensureLearningAssetGroup(groups, meta.folder_key, meta.folder, { parentKey: meta.parent_key || '', parentLabel: meta.parent_label || '', pathLabels: meta.path_labels });
      pushLearningGroupItem(group, card);
      if (meta.parent_key && meta.parent_key !== meta.folder_key) {
        const parent = ensureLearningAssetGroup(groups, meta.parent_key, meta.parent_label || humanizeLearningGroupKey(meta.parent_key));
        pushLearningGroupItem(parent, card);
      }
      return;
    }
    const meta = parseLearningAssetMeta(card);
    if (meta.group_key) {
      const group = ensureLearningAssetGroup(groups, meta.group_key, meta.group_label || humanizeLearningGroupKey(meta.group_key), { pathLabels: meta.path_labels });
      pushLearningGroupItem(group, card);
      return;
    }
    const labels = inferLearningAssetLabels(card);
    labels.forEach(label => {
      const key = normalizeLearningGroupKey(label);
      const group = ensureLearningAssetGroup(groups, key, label);
      pushLearningGroupItem(group, card);
    });
  });
  return [...groups.values()].sort((a, b) => Number(Boolean(a.parentKey)) - Number(Boolean(b.parentKey)) || b.items.length - a.items.length || a.label.localeCompare(b.label, 'zh-Hans-CN'));
}

function createEmptyLearningAssetGroup() {
  return { key: 'all', label: '暂无资产', items: [] };
}

function inferLearningAssetLabels(card) {
  const text = `${card?.title || ''} ${card?.content || ''} ${(card?.tags || []).join(' ')} ${card?.source || ''}`;
  const labels = [];
  const rules = [
    [/PPT|幻灯片|路演|汇报|演示/i, 'PPT 制作'],
    [/Word|排版|docx|长文档/i, 'Word 排版'],
    [/PRD|需求|验收|产品|原型/i, '需求分析'],
    [/数据|Excel|表格|指标|可视化|csv|xlsx/i, '数据处理'],
    [/Agent|自动化|工作流|流程|脚本|Skill|Prompt/i, '自动化工作流'],
    [/模板|template|清单|checklist/i, '模板'],
    [/阅读|书|笔记|知识|学习/i, '学习资料'],
    [/命盘|玄学|塔罗|星盘/i, '玄学命盘'],
  ];
  rules.forEach(([pattern, label]) => { if (pattern.test(text)) labels.push(label); });
  (card?.tags || []).slice(0, 3).forEach(tag => { if (tag && !labels.includes(tag)) labels.push(tag); });
  if (!labels.length) labels.push(humanizeEnumText(card?.source || card?.card_type || '文档 / 链接'));
  return [...new Set(labels)].slice(0, 3);
}

function normalizeLearningGroupKey(label) {
  return String(label || 'uncategorized').replace(/\s+/g, '-').replace(/[\/]/g, '-').toLowerCase();
}

function getLearningGroupLabelByKey(groupKey) {
  if (!groupKey) return '';
  const groups = buildLearningAssetGroups(latestKnowledgeCards);
  return groups.find(group => group.key === groupKey)?.label || humanizeLearningGroupKey(groupKey);
}

function humanizeLearningGroupKey(groupKey) {
  return humanizeEnumText(String(groupKey || '').replace(/-+/g, ' / '));
}

function summarizeLearningAssetGroup(group) {
  const files = getLearningAssetFiles(group.items);
  if (!files.length) return group.items.length ? '文件夹已创建 · 0 个文件' : '还没有资产内容。';
  const names = files.slice(0, 3).map(item => item.title).filter(Boolean).join('、');
  return `${names || group.label} · ${files.length} 个文件`;
}

function summarizeRelatedLearningAssets(group) {
  const files = getLearningAssetFiles(group.items);
  if (!files.length) return group.items.length ? '文件夹已创建；上传文件后会根据真实资产自动生成总结。' : '当前分类下暂无可聚合资产，上传或新建后会自动生成总结。';
  const combined = files.map(item => `${item.title || ''} ${item.content || ''} ${(item.tags || []).join(' ')}`).join(' ');
  const capabilities = inferLearningSummaryCapabilities(combined);
  const nouns = files.slice(0, 5).map(item => item.title).filter(Boolean);
  const capabilityText = capabilities.length ? `可复用能力包括${capabilities.join('、')}` : `已沉淀 ${files.length} 个相关资产`;
  return `${capabilityText}；代表资产：${nouns.join('、') || group.label}。`;
}

function inferLearningSummaryCapabilities(text) {
  const rules = [
    [/汇报|PPT|路演|演示/i, '汇报表达'],
    [/PRD|需求|验收|测试/i, '需求交付'],
    [/数据|指标|表格|Excel/i, '数据整理'],
    [/流程|工作流|自动化|Agent/i, '流程自动化'],
    [/模板|清单|复盘/i, '模板复用'],
    [/阅读|笔记|知识/i, '知识沉淀'],
  ];
  return rules.filter(([pattern]) => pattern.test(text)).map(([, label]) => label).slice(0, 4);
}

function parseLearningAssetMeta(card) {
  try {
    const meta = JSON.parse(card.content || '{}');
    if (meta && typeof meta === 'object') return meta;
  } catch {}
  return { type: humanizeEnumText(card.card_type || card.source || '资产') };
}

function compactLearningText(text) {
  return String(text || '').replace(/\s+/g, ' ').trim().slice(0, 80);
}

function formatLearningShortDate(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return '--/--';
  return `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`;
}

function formatLearningDate(value) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('zh-CN');
}

function sanitizeLearningDiaryHtml(value = '') {
  const text = String(value || '').trim();
  if (!text) return '';
  if (!/[<>]/.test(text)) return escapeHtml(text).replace(/\n/g, '<br>');
  return text
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?>[\s\S]*?<\/style>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '')
    .replace(/<(?!\/?(?:h2|h3|p|ul|ol|li|strong|b|em|i|blockquote|hr|br)\b)[^>]*>/gi, '')
    .replace(/<(h2|h3|p|ul|ol|li|strong|b|em|i|blockquote|hr|br)(?:\s[^>]*)?>/gi, '<$1>');
}
function getDefaultModuleStates() {
  return moduleSeeds.map(([module_key, module_name, score, current_focus]) => ({
    module_key,
    module_name,
    score,
    current_focus,
    status: 'active',
  }));
}
function renderTasksModule() {
  const todoTasks = sortTasksForModule(latestTasks.filter(task => task.status !== 'done'), 'todo');
  const importantIds = new Set(getTaskOrder('important'));
  const importantTasks = sortTasksForModule(todoTasks.filter(task => importantIds.has(task.id)), 'important');
  const normalTodoTasks = todoTasks.filter(task => !importantIds.has(task.id));
  const doneTasks = sortTasksForModule(latestTasks.filter(task => task.status === 'done'), 'done');
  const todayCount = todoTasks.filter(isDueToday).length;
  const overdueCount = todoTasks.filter(task => task.due_date && daysUntil(task.due_date) < 0).length;
  const healthCount = todoTasks.filter(task => task.module_key === 'health').length;
  const inventoryCount = todoTasks.filter(task => task.module_key === 'inventory').length;
  return `
    <div class="tasks-board">
      <details class="task-overview-drawer">
        <summary>筛选 / 统计 <span>${todoTasks.length} 待办 · ${doneTasks.length} 已办</span></summary>
        <div class="task-overview-card">
          <div class="task-scale-grid">
            <div class="task-scale-card"><span>待办总量</span><strong>${todoTasks.length}</strong></div>
            <div class="task-scale-card"><span>今日需要看</span><strong>${todayCount}</strong></div>
            <div class="task-scale-card"><span>重要固定</span><strong>${importantTasks.length}</strong></div>
            <div class="task-scale-card"><span>已办归档</span><strong>${doneTasks.length}</strong></div>
          </div>
          <div class="task-filter-row" aria-label="待办定位筛选">
            <button class="task-filter-chip" type="button" data-task-focus="today">今天${todayCount ? ` · ${todayCount}` : ''}</button>
            <button class="task-filter-chip" type="button" data-task-focus="overdue">逾期${overdueCount ? ` · ${overdueCount}` : ''}</button>
            <button class="task-filter-chip" type="button" data-task-focus="health">健康${healthCount ? ` · ${healthCount}` : ''}</button>
            <button class="task-filter-chip" type="button" data-task-focus="inventory">库存${inventoryCount ? ` · ${inventoryCount}` : ''}</button>
            <button class="task-filter-chip is-active" type="button" data-task-focus="all">全部待办</button>
          </div>
        </div>
      </details>
      <section class="task-zone task-create-zone">
        <div class="task-zone-head">
          <div>
            <strong>新增任务</strong>
            <span>一句话输入</span>
          </div>
        </div>
        <div class="task-create-card is-lite">
          <input class="task-agent-input" data-task-create-field="agent_text" placeholder="例：周五前买 5 片面膜放浴室柜；或：月底复查维生素 D" />
          <button type="button" data-task-action="create-task">加入待办</button>
        </div>
      </section>
      <section class="task-zone important-zone" data-task-zone="important">
        <div class="task-zone-head">
          <div>
            <strong>重要任务</strong>
            <span>${importantTasks.length} 件固定关注</span>
          </div>
        </div>
        <div class="task-paper-list important-list" data-task-list="important">
          ${importantTasks.length ? importantTasks.map(task => renderTaskPaper(task, 'important')).join('') : renderImportantPlaceholder()}
        </div>
      </section>
      <section class="task-zone" data-task-zone="todo">
        <div class="task-zone-head">
          <div>
            <strong>待办</strong>
            <span>${normalTodoTasks.length} 件</span>
          </div>
        </div>
        <div class="task-paper-list" data-task-list="todo">
          ${normalTodoTasks.length ? normalTodoTasks.map(task => renderTaskPaper(task, 'todo')).join('') : '<div class="module-empty task-drop-empty">待办是空的。新的任务会出现在这里。</div>'}
        </div>
      </section>
      <section class="task-zone done-zone" data-task-zone="done">
        ${renderDoneDrawer(doneTasks)}
      </section>
    </div>
  `;
}

function renderHealthModule() {
  const metricVersions = buildHealthMetricVersions();
  if (!selectedHealthMetricVersion || !metricVersions.some(version => version.key === selectedHealthMetricVersion)) {
    selectedHealthMetricVersion = metricVersions[0]?.key || '';
  }
  const metrics = buildHealthMetrics(selectedHealthMetricVersion);
  const ocrQueue = getHealthOcrQueue();
  const supplements = buildSupplementState(metrics);
  const movementVersions = buildHealthMovementVersions();
  if (!selectedHealthMovementVersion || !movementVersions.some(version => version.key === selectedHealthMovementVersion)) {
    selectedHealthMovementVersion = movementVersions[0]?.key || '';
  }
  const movementLogs = getHealthMovementLogs(selectedHealthMovementVersion);
  const review = buildHealthReview(metrics, supplements, movementLogs);
  const actions = buildHealthActions(metrics, supplements, review);

  return `
    <div class="health2-workbench">
      <section class="health2-paper health2-main">
        <div class="health2-head">
          <div>
            <span>Personal indicators</span>
            <h3>个人指标数据</h3>
          </div>
          <div class="health2-tools">
            <em>${metrics.length} 项记录</em>
            <label class="health2-plus" title="上传报告单 / 病例 / PDF">
              <input type="file" data-health-upload="ocr" accept="image/*,.pdf" multiple />
              <b>＋</b>
            </label>
          </div>
        </div>
        <div class="health2-version-bar">${renderHealthVersionTabs(metricVersions, selectedHealthMetricVersion, 'metric')}</div>
        <div class="health2-metrics">
          ${metrics.length ? metrics.map(renderHealthMetricCard).join('') : renderHealthMetricEmpty()}
          ${renderHealthOcrQueue(ocrQueue)}
        </div>
      </section>

      <aside class="health2-side">
        <section class="health2-paper health2-card">
          <div class="health2-head compact"><h3>补剂清单</h3></div>
          ${renderSupplementPanel(supplements)}
        </section>

        <section class="health2-paper health2-card">
          <div class="health2-head compact">
            <h3>运动代谢</h3>
          </div>
          <div class="health2-version-bar small">${renderHealthVersionTabs(movementVersions, selectedHealthMovementVersion, 'movement')}</div>
          ${renderMovementPanel(movementLogs)}
        </section>

        <section class="health2-paper health2-card">
          <div class="health2-head compact">
            <h3>健康复盘</h3>
            <div class="health2-tools health2-tip-tools">
              <span class="health2-tip">自动分析</span>
              <button type="button" class="health2-icon" data-health-action="refresh-review" title="刷新复盘">↻</button>
            </div>
          </div>
          ${renderHealthReviewPanel(review)}
        </section>

        <section class="health2-paper health2-card action-paper">
          <div class="health2-head compact">
            <h3>行动建议</h3>
            <div class="health2-tools health2-tip-tools health2-tip-tools--solo">
              <span class="health2-tip">勾选后进任务</span>
            </div>
          </div>
          ${renderHealthActions(actions)}
        </section>
      </aside>
    </div>
  `;
}

function buildHealthMetricVersions() {
  const versionMap = new Map();
  latestHealthMetrics.forEach(metric => {
    const date = formatHealthDate(metric.measured_at || metric.created_at);
    if (!date || date === '未记录日期') return;
    const key = compactDateKey(date);
    if (!versionMap.has(key)) versionMap.set(key, { key, date, label: key, updatedNames: [] });
    versionMap.get(key).updatedNames.push(metric.metric_name);
  });
  return [...versionMap.values()].sort((a, b) => b.date.localeCompare(a.date));
}

function buildHealthMetrics(versionKey = '') {
  const metricVersions = buildHealthMetricVersions();
  const selectedVersion = metricVersions.find(version => version.key === versionKey) || metricVersions[0];
  const selectedDate = selectedVersion?.date || '9999-12-31';
  const latestByName = new Map();

  latestHealthMetrics
    .filter(metric => formatHealthDate(metric.measured_at || metric.created_at) <= selectedDate)
    .sort((a, b) => formatHealthDate(b.measured_at || b.created_at).localeCompare(formatHealthDate(a.measured_at || a.created_at)))
    .forEach(metric => {
      if (latestByName.has(metric.metric_name)) return;
      const date = formatHealthDate(metric.measured_at || metric.created_at);
      latestByName.set(metric.metric_name, {
        id: metric.id,
        name: metric.metric_name,
        value: metric.value || metric.numeric_value,
        unit: metric.unit || '',
        reference: metric.reference_range || '参考区间待补',
        status: metric.status || inferHealthMetricStatus(metric),
        notes: metric.notes || '',
        date,
        source: 'metric',
        updatedInVersion: Boolean(selectedVersion && compactDateKey(date) === selectedVersion.key),
      });
    });

  const metricRows = [...latestByName.values()];
  if (metricRows.length) return metricRows;

  return latestHealthLogs
    .filter(isHealthMetricFallbackLog)
    .slice(0, 8)
    .map(row => ({
      id: row.id,
      name: row.log_type || '健康观察',
      value: row.summary,
      unit: '',
      reference: row.structured_json?.reference_range || '参考区间待结构化',
      status: inferHealthTextStatus(row.summary),
      notes: row.structured_json?.notes || '',
      date: row.logged_at || row.created_at,
      source: 'log',
      updatedInVersion: false,
    }));
}

function renderHealthVersionTabs(versions, selectedKey, scope) {
  if (!versions.length) return '<span class="health2-version-empty">暂无版本</span>';
  return versions.map(version => `
    <button type="button" class="health2-version ${version.key === selectedKey ? 'is-active' : ''}" data-health-action="select-version" data-health-scope="${scope}" data-health-version="${version.key}" title="本版更新：${escapeHtml([...new Set(version.updatedNames || [])].join('、') || '记录')}">${escapeHtml(version.label)}</button>
  `).join('');
}

function inferHealthMetricStatus(metric) {
  const text = `${metric.metric_name || ''} ${metric.value || ''} ${metric.notes || ''}`;
  return inferHealthTextStatus(text);
}

function isHealthMetricFallbackLog(row) {
  const section = row?.structured_json?.health_section || '';
  if (['supplement', 'movement', 'review', 'ocr_upload'].includes(section)) return false;
  const text = `${row?.log_type || ''} ${row?.summary || ''}`;
  return /体检|指标|尿蛋白|甲状腺|血糖|尿酸|血脂|铁蛋白|血红蛋白|胆固醇|甘油三酯|LDL|HDL/i.test(text);
}

function inferHealthTextStatus(text) {
  if (/偏低|低|↓|不足|缺乏|异常|风险|尿蛋白|蛋白\+|偏高|高|↑/.test(String(text || ''))) return '异常';
  if (/正常偏低|临界|观察|待复查/.test(String(text || ''))) return '观察';
  return '正常';
}

function isHealthMetricAbnormal(metric) {
  return /异常|偏低|偏高|低|高|不足|缺乏|风险|待复查|观察/.test(`${metric.status || ''} ${metric.value || ''} ${metric.notes || ''}`);
}

function renderHealthMetricCard(metric) {
  const abnormal = isHealthMetricAbnormal(metric);
  const trend = /低|不足|缺乏|↓/.test(`${metric.status} ${metric.value}`) ? '↓' : /高|↑/.test(`${metric.status} ${metric.value}`) ? '↑' : '';
  const deleteAction = metric.source === 'log'
    ? `data-health-action="delete-log" data-health-log-id="${metric.id}" title="删除指标来源记录"`
    : `data-health-action="delete-metric" data-health-metric-id="${metric.id}" title="删除指标"`;
  return `
    <article class="health2-row ${abnormal ? 'is-abnormal' : ''} ${metric.updatedInVersion ? 'is-updated' : ''}">
      <div>
        <div class="health2-row-main">
          <strong>${escapeHtml(metric.name || '未命名指标')}</strong>
          <span>${escapeHtml(formatHealthDate(metric.date))}${metric.updatedInVersion ? ' · 本版更新' : ''}</span>
        </div>
        <p>${escapeHtml(metric.value || '待补数值')} ${escapeHtml(metric.unit || '')} ${trend ? `<b>${trend}</b>` : ''} ${abnormal ? `<em>（${escapeHtml(metric.status || '需关注')}）</em>` : ''}</p>
        <small>正常区间：${escapeHtml(metric.reference || '待补')}</small>
        ${metric.notes ? `<small>备注：${escapeHtml(metric.notes)}</small>` : ''}
      </div>
      ${metric.id ? `<button type="button" class="health2-delete" ${deleteAction}>×</button>` : ''}
    </article>
  `;
}

function renderHealthMetricEmpty() {
  return renderHealthEmptyNote('还没有结构化指标：体检指标、代谢观察、体力耐力、睡眠质量会集中贴在这里。');
}

function getHealthOcrQueue() {
  return latestHealthLogs
    .filter(row => row.structured_json?.health_section === 'ocr_upload')
    .slice(0, 5);
}

function renderHealthOcrQueue(rows) {
  if (!rows.length) return '';
  return `
    <div class="health2-ocr-queue" aria-label="待 OCR 队列">
      <strong>待识别报告</strong>
      ${rows.map(row => `
        <article class="health2-row health2-ocr-row">
          <div>
            <div class="health2-row-main">
              <strong>${escapeHtml(row.structured_json?.file_name || row.summary || '待识别文件')}</strong>
              <span>${escapeHtml(formatHealthDate(row.logged_at || row.created_at))}</span>
            </div>
            <p>${escapeHtml(row.structured_json?.ocr_status === 'pending_agent' ? '等待 Agent OCR 识别' : row.summary || '待处理')}</p>
            <small>来源：上传报告单 / PDF；识别后会进入个人指标数据。</small>
          </div>
          <button type="button" class="health2-delete" data-health-action="delete-log" data-health-log-id="${row.id}" title="删除待识别记录">×</button>
        </article>
      `).join('')}
    </div>
  `;
}

function buildSupplementState(metrics) {
  const stored = latestHealthLogs
    .filter(row => row.structured_json?.health_section === 'supplement')
    .map(row => {
      const type = row.structured_json?.supplement_type || 'taking';
      const name = normalizeSupplementName(row.structured_json?.name || row.summary);
      return {
        id: row.id,
        name,
        type,
        reason: row.structured_json?.reason || '',
        source: 'manual',
      };
    });
  const takingNames = new Set(stored.filter(item => item.type === 'taking').map(item => item.name));
  latestHealthLogs.forEach(row => {
    const section = row.structured_json?.health_section || '';
    if (section === 'supplement') return;
    const text = `${row.log_type || ''} ${row.summary || ''}`;
    if (!/补剂|维生素|D3|K2|鱼油|镁|肌醇|B6|B12|铁|服用|在吃|用药/i.test(text)) return;
    extractSupplementNames(text).forEach(name => takingNames.add(normalizeSupplementName(name)));
  });
  latestInventoryItems.forEach(item => {
    const text = `${item.name || ''} ${item.category || ''} ${item.shelf_name || ''} ${item.notes || ''}`;
    if (/补剂|维生素|鱼油|镁|肌醇|B6|B12|D3|K2/i.test(text)) extractSupplementNames(text).forEach(name => takingNames.add(normalizeSupplementName(name)));
  });
  const inferredTaking = [...takingNames]
    .filter(name => !stored.some(item => normalizeSupplementName(item.name) === name && item.type === 'taking'))
    .map(name => ({ id: '', name, type: 'taking', reason: '从健康记录或库存识别', source: 'inferred' }));
  const suggestions = buildSupplementSuggestions(metrics, new Set([...takingNames]));
  const manualCandidates = stored.filter(item => item.type === 'candidate');
  return { taking: [...stored.filter(item => item.type === 'taking'), ...inferredTaking], suggestions: [...manualCandidates, ...suggestions] };
}

function normalizeSupplementName(name) {
  const text = String(name || '').trim();
  if (/^b12$/i.test(text)) return 'B12';
  if (/^b6$/i.test(text)) return 'B6';
  if (/^d3$/i.test(text) || /维生素D|维D/i.test(text)) return 'D3';
  if (/^k2$/i.test(text)) return 'K2';
  return text;
}

function extractSupplementNames(text) {
  const names = [];
  const rules = [
    [/D3|维生素D|维D/i, 'D3'],
    [/K2/i, 'K2'],
    [/鱼油|Omega/i, '鱼油'],
    [/镁/i, '镁'],
    [/肌醇/i, '肌醇'],
    [/B6/i, 'B6'],
    [/B12/i, 'B12'],
    [/铁蛋白|补铁|铁剂/i, '铁剂'],
  ];
  rules.forEach(([pattern, name]) => {
    if (pattern.test(text) && !names.includes(name)) names.push(name);
  });
  return names;
}

function buildSupplementSuggestions(metrics, takingNames) {
  const suggestions = [];
  const metricText = metrics.map(metric => `${metric.name} ${metric.value} ${metric.status} ${metric.notes}`).join(' ');
  if (/维生素D|维D|D3/i.test(metricText) && /偏低|低|不足|缺乏|观察/.test(metricText) && !takingNames.has('D3')) {
    suggestions.push({ id: '', name: '评估补充 D3', type: 'candidate', reason: '维生素 D 指标偏低或临界，且当前未识别到正在服用 D3。', source: 'generated' });
  }
  if (/B12/i.test(metricText) && /偏低|低|不足|缺乏|观察/.test(metricText) && !takingNames.has('B12')) {
    suggestions.push({ id: '', name: '评估补充 B12', type: 'candidate', reason: 'B12 指标需要关注，当前未识别到正在服用 B12。', source: 'generated' });
  }
  if (/铁蛋白|贫血|血红蛋白/i.test(metricText) && /偏低|低|不足|缺乏|观察/.test(metricText) && !takingNames.has('铁剂')) {
    suggestions.push({ id: '', name: '评估铁蛋白与补铁', type: 'candidate', reason: '铁相关指标需要关注，建议先结合体检结果判断。', source: 'generated' });
  }
  return suggestions.filter(item => !isHealthSuggestionDismissed('supplement', item.name));
}

function renderSupplementPanel(supplements) {
  const takingRows = renderHealthInlineAdd('supplement-taking', 'Enter 添加正在服用');
  const candidateRows = renderHealthInlineAdd('supplement-candidate', 'Enter 添加待补充建议');
  return `
    <div class="health2-supplements">
      <section>
        <div class="health2-subhead"><strong>在服用</strong></div>
        <div class="health2-list">${takingRows}${supplements.taking.length ? supplements.taking.map(renderSupplementChip).join('') : renderHealthEmptyNote('暂无正在服用记录')}</div>
      </section>
      <section>
        <div class="health2-subhead"><strong>待补充</strong></div>
        <div class="health2-list">${candidateRows}${supplements.suggestions.length ? supplements.suggestions.map(renderSupplementSuggestion).join('') : renderHealthEmptyNote('暂无动态补充建议')}</div>
      </section>
    </div>
  `;
}

function renderHealthInlineAdd(target, placeholder) {
  return `
    <div class="health2-inline-add">
      <input data-health-add="${target}" placeholder="${escapeHtml(placeholder)}" autocomplete="off" />
    </div>
  `;
}

function renderHealthEmptyNote(text) {
  return `<div class="health2-empty">${escapeHtml(text)}</div>`;
}

function renderSupplementChip(item) {
  return `<article class="health2-chip" title="${escapeHtml(item.reason || item.source || '')}"><span>${escapeHtml(item.name)}</span>${item.id ? `<button type="button" class="health2-delete" data-health-action="delete-log" data-health-log-id="${item.id}" title="删除补剂">×</button>` : ''}</article>`;
}

function renderSupplementSuggestion(item) {
  return `<article class="health2-chip" title="${escapeHtml(item.reason || item.source || '')}"><span>${escapeHtml(item.name)}</span>${item.id ? `<button type="button" class="health2-delete" data-health-action="delete-log" data-health-log-id="${item.id}" title="删除补剂建议">×</button>` : `<button type="button" class="health2-delete" data-health-action="dismiss-health-suggestion" data-health-scope="supplement" data-health-title="${escapeHtml(item.name)}" title="隐藏建议">×</button>`}</article>`;
}

function buildHealthMovementVersions() {
  const logs = getAllMovementLogs();
  const versionMap = new Map();
  logs.forEach(row => {
    const date = formatHealthDate(row.logged_at || row.created_at);
    const key = compactDateKey(date);
    if (!key) return;
    if (!versionMap.has(key)) versionMap.set(key, { key, date, label: key, updatedNames: [] });
    versionMap.get(key).updatedNames.push(row.summary || getMovementTitle(row.summary || row.log_type) || '运动代谢');
  });
  return [...versionMap.values()].sort((a, b) => b.date.localeCompare(a.date));
}

function getAllMovementLogs() {
  return latestHealthLogs.filter(row => row.structured_json?.health_section === 'movement' || /运动|代谢|体力|耐力|睡眠|exercise|metabolism|sleep/i.test(`${row.log_type || ''} ${row.summary || ''}`));
}

function getHealthMovementLogs(versionKey = '') {
  const logs = getAllMovementLogs();
  if (!versionKey) return logs;
  return logs.filter(row => compactDateKey(formatHealthDate(row.logged_at || row.created_at)) === versionKey);
}

function renderMovementPanel(logs) {
  const addRow = renderHealthInlineAdd('movement', 'Enter 添加运动 / 代谢 / 睡眠记录');
  if (!logs.length) return `<div class="health2-list">${addRow}${renderHealthEmptyNote('暂无运动、代谢、睡眠记录')}</div>`;
  return `<div class="health2-list">${addRow}${logs.slice(0, 8).map(renderMovementRow).join('')}</div>`;
}

function renderMovementRow(row) {
  const title = getMovementTitle(row.summary || row.log_type || '运动代谢记录');
  const detail = title === row.summary ? formatHealthDate(row.logged_at || row.created_at) : row.summary;
  return `<article class="health2-row"><div><strong>${escapeHtml(title)}</strong><small>${escapeHtml(detail || '')}</small></div><button type="button" class="health2-delete" data-health-action="delete-log" data-health-log-id="${row.id}" title="删除记录">×</button></article>`;
}

function getMovementTitle(summary) {
  const text = String(summary || '').trim();
  const rules = [
    [/睡|睡眠|入睡|醒/i, '睡眠记录'],
    [/游泳/i, '游泳'],
    [/跑步|慢跑/i, '跑步'],
    [/散步|走路|步行/i, '步行'],
    [/力量|撸铁|健身|训练/i, '力量训练'],
    [/瑜伽|拉伸/i, '拉伸放松'],
    [/体重|称重/i, '体重记录'],
    [/代谢|消耗|热量|卡路里/i, '代谢记录'],
  ];
  const matched = rules.find(([pattern]) => pattern.test(text));
  if (matched) return matched[1];
  return text.length > 16 ? text.slice(0, 16) + '…' : text || '运动代谢记录';
}

function parseHealthHours(text) {
  const raw = String(text || '').replace(/\b[A-Za-z]+\d+[A-Za-z0-9-]*\b/g, ' ');
  const value = raw.match(/(?:睡眠|睡了|睡|入睡|休息|睡觉)[^\d一二两三四五六七八九十]{0,8}(\d+(?:\.\d+)?|一|二|两|三|四|五|六|七|八|九|十)\s*(?:h|H|小时|个小时)/)
    || raw.match(/(\d+(?:\.\d+)?|一|二|两|三|四|五|六|七|八|九|十)\s*(?:h|H|小时|个小时)[^，。；;]{0,8}(?:睡眠|睡了|睡|入睡|休息|睡觉)/);
  return value ? normalizeChineseNumber(value[1]) : null;
}

function analyzeSleepAndMovement(movementLogs) {
  const sleepLogs = movementLogs.filter(row => /睡|睡眠|入睡|醒/i.test(row.summary || ''));
  const exerciseLogs = movementLogs.filter(row => /运动|游泳|跑步|步行|散步|力量|训练|瑜伽|拉伸|健身/i.test(row.summary || ''));
  const latestSleepHours = sleepLogs.map(row => parseHealthHours(row.summary)).find(value => Number.isFinite(value));
  const latestExercise = exerciseLogs[0]?.summary || '';
  const notes = [];

  if (Number.isFinite(latestSleepHours)) {
    if (latestSleepHours < 6) notes.push(`最近睡眠约 ${latestSleepHours}h，明显偏少，今天尽量降低任务强度；如果中午有空，可以补一个 20 分钟左右的小睡，今晚尽量提前入睡补觉`);
    else if (latestSleepHours < 7) notes.push(`最近睡眠约 ${latestSleepHours}h，略不足，建议今晚把入睡时间前移一点，并观察白天精神和食欲变化`);
    else if (latestSleepHours <= 9) notes.push(`最近睡眠约 ${latestSleepHours}h，时长看起来基本够，继续观察睡醒后的恢复感`);
    else notes.push(`最近睡眠约 ${latestSleepHours}h，时长偏长，留意是否仍疲惫、压力过高或恢复不足`);
  } else if (sleepLogs.length) {
    notes.push('已有睡眠记录，但时长还不够结构化，后续建议记录“睡了几小时 + 体感”。');
  }

  if (latestExercise) notes.push(`最近运动记录：${latestExercise}，建议结合第二天疲劳感判断运动量是否合适`);
  return notes;
}

function isMeaningfulSupplementName(name) {
  const text = String(name || '').trim();
  if (!text) return false;
  if (/^\d+(?:\.\d+)?$/.test(text)) return false;
  return /[\u4e00-\u9fa5A-Za-z]/.test(text);
}
function analyzeSupplementFit(metrics, supplements) {
  const names = supplements.taking.map(item => normalizeSupplementName(item.name)).filter(isMeaningfulSupplementName);
  const nameSet = new Set(names.map(name => name.toLowerCase()));
  const metricText = metrics.map(metric => `${metric.name} ${metric.value} ${metric.status} ${metric.notes}`).join(' ');
  const notes = [];

  if (/维生素D|维D|D3/i.test(metricText) && /偏低|低|不足|缺乏|观察|异常/.test(metricText) && !nameSet.has('d3')) notes.push('指标里有维D/D3相关关注点，但未看到 D3 在服用记录，可考虑补充或复查后再决定。');
  if (/B12/i.test(metricText) && /偏低|低|不足|缺乏|观察|异常/.test(metricText) && !nameSet.has('b12')) notes.push('指标里有 B12 关注点，但未看到 B12 在服用记录，可以结合饮食和体检结果评估。');
  if (nameSet.has('d3') && nameSet.has('k2')) notes.push('D3 与 K2 通常是协同思路，重点留意剂量、频次和体检指标变化。');
  if ((nameSet.has('铁剂') || nameSet.has('铁')) && (nameSet.has('镁') || nameSet.has('钙'))) notes.push('铁剂和镁/钙同服可能影响吸收，建议错开服用时间。');
  if (nameSet.has('鱼油')) notes.push('鱼油相关补剂建议留意肠胃反应；如有手术、出血风险或用药情况，需要谨慎。');
  if (notes.length && names.length) notes.unshift(`当前在服用：${names.slice(0, 5).join('、')}`);
  return notes;
}

function analyzeMetricFocus(metrics) {
  const abnormal = metrics.filter(isHealthMetricAbnormal);
  if (!metrics.length || !abnormal.length) return [];
  return abnormal.slice(0, 4).map(metric => `${metric.name} 需要关注：当前 ${metric.value || '异常'}，参考区间 ${metric.reference || '待补'}，建议结合症状和复查时间判断。`);
}

function hasActionableHealthText(text) {
  const value = String(text || '').trim();
  if (!value) return false;
  if (/无法判断|暂时无法判断|暂无|未看到|还不足/.test(value) && !/建议|需要|优先|补充|记录|复查|观察|调整|错开|留意/.test(value)) return false;
  return /异常|偏低|偏高|不足|风险|建议|需要|优先|补充|记录|复查|观察|调整|错开|留意|谨慎|提前|小睡|剂量|频次|时长/.test(value);
}

function uniqueActionableHealthNotes(notes) {
  const seen = new Set();
  return notes
    .map(note => String(note || '').trim())
    .filter(hasActionableHealthText)
    .filter(note => {
      const key = note.replace(/\s+/g, '');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function hasReviewEvidence({ metrics, movementCount, supplementCount }) {
  return Boolean(metrics.length || movementCount || supplementCount);
}

function buildHealthInsufficientReview({ metrics, movementCount, supplementCount }) {
  if (!hasReviewEvidence({ metrics, movementCount, supplementCount })) {
    return '当前健康数据还不足，暂不生成复盘结论。建议先补充一条可判断的数据，例如体检指标、睡眠时长、运动记录、补剂剂量/频次或主观体感。';
  }
  if (!metrics.length && !movementCount && supplementCount) {
    return '当前只记录了补剂名称，暂不生成健康判断。建议补充剂量、频次、服用时长，或关联体检指标后再复盘。';
  }
  return '';
}

function buildHealthReview(metrics, supplements, movementLogs) {
  const movementCount = movementLogs.length;
  const meaningfulSupplements = supplements.taking.filter(item => isMeaningfulSupplementName(item.name));
  const supplementCount = meaningfulSupplements.length;
  const abnormalMetrics = metrics.filter(isHealthMetricAbnormal);
  const sleepHours = movementLogs
    .filter(row => /睡|睡眠|入睡|醒/i.test(row.summary || ''))
    .map(row => parseHealthHours(row.summary))
    .find(value => Number.isFinite(value));
  const hasExercise = movementLogs.some(row => /运动|游泳|跑步|步行|散步|力量|训练|瑜伽|拉伸|健身/i.test(row.summary || ''));
  const riskLevel = abnormalMetrics.length >= 2 || (Number.isFinite(sleepHours) && sleepHours < 6) ? '中' : '低';
  const insufficientReview = buildHealthInsufficientReview({ metrics, movementCount, supplementCount });
  if (insufficientReview) return insufficientReview;

  const sections = [];
  const improvementPoints = [];
  const riskPoints = [];
  const metricFocus = analyzeMetricFocus(metrics);
  const supplementNotes = uniqueActionableHealthNotes(analyzeSupplementFit(metrics, supplements));
  const movementNotes = movementCount ? uniqueActionableHealthNotes(analyzeSleepAndMovement(movementLogs)) : [];
  const hasActionableEvidence = Boolean(abnormalMetrics.length || Number.isFinite(sleepHours) || hasExercise || supplementNotes.length);
  if (!hasActionableEvidence) {
    return '当前记录暂未形成可行动的健康建议，因此不展开复盘。后续出现异常指标、睡眠时长、运动记录或补剂剂量变化后再生成。';
  }

  if (abnormalMetrics.length) riskPoints.push(`${abnormalMetrics[0].name} 异常或需观察，需要结合参考区间、症状和复查确认`);
  if (Number.isFinite(sleepHours) && sleepHours < 7) {
    improvementPoints.push('优先补睡眠：今晚提前收尾，必要时中午小睡20分钟');
    if (sleepHours < 6) riskPoints.push('睡眠明显不足可能影响代谢、情绪和恢复');
  }
  if (hasExercise) improvementPoints.push('根据第二天疲劳感调整运动量，不要只看运动时长');
  if (supplementNotes.length && supplementCount) improvementPoints.push('补齐补剂剂量、频次、服用时间和服用时长，方便判断是否匹配当前指标');

  if (riskPoints.length || improvementPoints.length) {
    const summaryParts = [];
    if (riskPoints.length) summaryParts.push(`风险等级暂评为${riskLevel}`);
    if (improvementPoints.length) summaryParts.push(`当前优先处理 ${Math.min(improvementPoints.length, 3)} 件事`);
    sections.push(`本阶段健康复盘：${summaryParts.join('，')}。仅基于已记录数据，不替代医生诊断。`);
  }
  const improvementLabels = ['最重要的改善点', '下一步优先改善', '本次建议优先做'];
  const actionableImprovements = uniqueActionableHealthNotes(improvementPoints).slice(0, 3);
  if (actionableImprovements.length) sections.push(`${improvementLabels[healthReviewRefreshCount % improvementLabels.length]}：${actionableImprovements.join('；')}。`);
  const riskLabels = ['最重要的风险点', '当前需要谨慎看待的点', '本次复盘的风险提醒'];
  const actionableRisks = uniqueActionableHealthNotes(riskPoints).slice(0, 3);
  if (actionableRisks.length) sections.push(`${riskLabels[healthReviewRefreshCount % riskLabels.length]}：${actionableRisks.join('；')}。如出现明显不适、持续异常或红旗症状，应咨询医生或复查。`);

  const actionableMetricFocus = uniqueActionableHealthNotes(metricFocus);
  if (actionableMetricFocus.length) sections.push(`指标变化与身体关注：${actionableMetricFocus.join(' ')}`);
  if (supplementNotes.length) sections.push(`补剂合理性检查：${supplementNotes.join('；')}。`);
  if (movementNotes.length) sections.push(`运动、睡眠与恢复：${movementNotes.join(' ')}`);

  if (actionableImprovements.length) sections.push(`下阶段行动计划：${actionableImprovements.map((point, index) => `${index + 1}. ${point}`).join('；')}。`);
  return sections.length ? sections.join('\n') : '当前记录暂未形成可行动的健康建议，因此不展开复盘。';
}

function renderHealthReviewPanel(review) {
  if (/数据还不足|开始补齐|暂无|暂不生成|暂未形成/.test(review)) return renderHealthEmptyNote(review);
  return `<p class="health2-review">${escapeHtml(review)}</p>`;
}

function buildHealthActions(metrics, supplements, review) {
  const actions = [];
  const abnormal = metrics.find(isHealthMetricAbnormal);
  if (abnormal) {
    actions.push({ title: `复查/关注${abnormal.name}`, desc: `${abnormal.name} 当前为 ${abnormal.value || '异常'}，参考区间：${abnormal.reference || '待补'}。` });
  }
  supplements.suggestions.slice(0, 2).forEach(item => {
    actions.push({ title: item.name, desc: item.reason || '由补剂清单动态生成。' });
  });
  if (/睡眠约.+(偏少|不足)|提前入睡|小睡|最近运动记录：/.test(review)) {
    actions.push({ title: '记录 7 天睡眠与运动体感', desc: '连续记录睡眠质量、运动消耗、体力耐力，用于下一次健康复盘。' });
  }
  return actions.filter(action => !isHealthSuggestionDismissed('action', action.title));
}

function renderHealthActions(actions) {
  const actionRows = actions.length ? actions.map((action, index) => `
    <article class="health2-action">
      <label><input type="checkbox" data-health-action-check="${index}" data-task-title="${escapeHtml(action.title)}" data-task-desc="${escapeHtml(action.desc)}" /><span></span></label>
      <div><strong>${escapeHtml(action.title)}</strong><small>${escapeHtml(action.desc)}</small></div>
      <button type="button" class="health2-delete" data-health-action="dismiss-health-suggestion" data-health-scope="action" data-health-title="${escapeHtml(action.title)}" title="删除建议">×</button>
    </article>
  `).join('') : renderHealthEmptyNote('暂无行动建议');
  return `<div class="health2-list">${actionRows}<div class="health2-toolbar"><button type="button" data-health-action="create-selected-health-tasks">-生成任务</button><button type="button" data-health-action="clear-health-actions">清空</button></div></div>`;
}

function formatHealthDate(value) {
  if (!value) return '未记录日期';
  return String(value).slice(0, 10);
}

function compactDateKey(date) {
  if (!date || date === '未记录日期') return '';
  const clean = String(date).slice(2, 10).replaceAll('-', '');
  return /^\d{6}$/.test(clean) ? clean : '';
}

function isHealthSuggestionDismissed(scope, title) {
  return localStorage.getItem(healthDismissKey(scope, title)) === '1';
}

function healthDismissKey(scope, title) {
  return `personal_sop_health_dismiss_${currentUser?.id || 'anonymous'}_${scope}_${title}`;
}
function renderImportantPlaceholder() {
  return `
    <div class="important-placeholder task-drop-empty">
      <span class="placeholder-paper one"></span>
      <span class="placeholder-paper two"></span>
      <span class="placeholder-pin"></span>
    </div>
  `;
}

function renderDoneDrawer(doneTasks) {
  const months = buildDoneMonthStats(doneTasks);
  const flows = buildDoneFlowStats(doneTasks);
  return `
    <details class="done-drawer">
      <summary>已办 <span>${doneTasks.length} 件 · 点击展开收容区</span></summary>
      <div class="done-archive-card">
        <div class="done-archive-top">
          <div>
            <strong>已办收容区</strong>
            <span>外层只保留一个已办按钮；展开后查看完成事项、完成时间和关联模块。</span>
            <p>完成记录按用户真实操作留存，不在列表里做解释性批注。</p>
          </div>
          <div class="done-archive-actions">
            <button type="button" class="is-active" data-done-panel-button="search">搜索已办</button>
            <button type="button" data-done-panel-button="month">按月筛选</button>
            <button type="button" data-done-panel-button="flow">关联模块</button>
          </div>
        </div>
        <div class="done-filter-panel is-active" data-done-panel="search">
          <div class="done-filter-title"><strong>搜索已办</strong><span>输入关键词后，下方已办记录即时过滤</span></div>
          <input class="done-filter-input" data-done-search placeholder="搜索：面膜 / 体检 / 库存 / 2026-11" />
          <div class="done-filter-result" data-done-result>当前显示 ${doneTasks.length} 条已办记录</div>
        </div>
        <div class="done-filter-panel" data-done-panel="month">
          <div class="done-filter-title"><strong>按月筛选</strong><span>按完成时间查看历史记录</span></div>
          <div class="done-filter-options">
            <button type="button" class="done-filter-chip is-active" data-done-month="all">全部月份</button>
            ${months.map(month => `<button type="button" class="done-filter-chip" data-done-month="${month.key}">${month.key} · ${month.count} 件</button>`).join('')}
          </div>
          <div class="done-filter-result" data-done-month-result>默认展示全部月份。</div>
        </div>
        <div class="done-filter-panel" data-done-panel="flow">
          <div class="done-filter-title"><strong>关联模块</strong><span>按记录关联的模块筛选</span></div>
          <div class="done-filter-options">
            <button type="button" class="done-filter-chip is-active" data-done-flow="all">全部</button>
            ${flows.map(flow => `<button type="button" class="done-filter-chip" data-done-flow="${flow.key}">${escapeHtml(flow.label)} · ${flow.count}</button>`).join('')}
          </div>
          <div class="done-filter-result" data-done-flow-result>默认展示全部关联模块。</div>
        </div>
        <div class="done-months">${months.slice(0, 6).map(month => `<div class="done-month"><b>${month.key}</b><small>${month.count} 件完成</small></div>`).join('') || '<div class="done-month"><b>暂无</b><small>完成后会归档</small></div>'}</div>
        <div class="done-latest-title">最近完成</div>
        <div class="task-paper-list" data-task-list="done-preview">
          ${doneTasks.length ? doneTasks.map(task => renderTaskPaper(task, 'done')).join('') : '<div class="module-empty">完成后的任务会移动到这里。</div>'}
        </div>
        <div class="done-filter-empty" data-done-empty>没有匹配的已办记录，清空搜索或切换筛选条件。</div>
      </div>
    </details>
  `;
}

function buildDoneMonthStats(doneTasks) {
  const map = new Map();
  doneTasks.forEach(task => {
    const key = formatDoneMonth(task);
    map.set(key, (map.get(key) || 0) + 1);
  });
  return [...map.entries()].map(([key, count]) => ({ key, count })).sort((a, b) => b.key.localeCompare(a.key));
}

function buildDoneFlowStats(doneTasks) {
  const map = new Map();
  doneTasks.forEach(task => {
    const key = task.module_key || 'none';
    map.set(key, { key, label: getTaskSourceLabel(task), count: (map.get(key)?.count || 0) + 1 });
  });
  return [...map.values()].sort((a, b) => b.count - a.count);
}

function formatDoneMonth(task) {
  const date = new Date(task.updated_at || task.created_at || Date.now());
  if (Number.isNaN(date.getTime())) return '未知月份';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function getTaskSourceLabel(task) {
  if (!task.module_key) return '无关联模块';
  return moduleSeeds.find(([key]) => key === task.module_key)?.[1] || task.module_key;
}

function getTaskDoneFlow(task) {
  return task.module_key || 'none';
}

function renderTaskPaper(task, zone) {
  const isDone = zone === 'done';
  const isImportant = zone === 'important';
  const completedLabel = isDone ? formatDateTime(task.updated_at || task.created_at) : '';
  const dueLabel = task.due_date || '无截止日期';
  const createdLabel = formatDateTime(task.created_at);
  const doneHoverTitle = `完成时间：${completedLabel}${task.due_date ? `｜截止日期：${task.due_date}` : ''}｜添加日期：${createdLabel}`;
  const sourceLabel = getTaskSourceLabel(task);
  const doneMonth = formatDoneMonth(task);
  const doneFlow = getTaskDoneFlow(task);
  return `
    <article class="task-paper ${isDone ? 'is-done' : ''} ${isImportant ? 'is-important' : ''}" draggable="true" data-task-id="${task.id}" data-task-zone="${zone}" data-done-title="${escapeHtml(`${task.title || ''} ${task.next_action || ''} ${sourceLabel}`)}" data-done-month="${doneMonth}" data-done-flow="${doneFlow}" title="${isDone ? doneHoverTitle : '拖拽可排序'}">
      <label class="task-check">
        <input type="checkbox" data-task-toggle="${task.id}" ${isDone ? 'checked' : ''} />
        <span></span>
      </label>
      <div class="task-paper-main">
        <div class="task-editable-copy" data-task-action="edit" data-task-id="${task.id}" title="点击编辑标题和描述">
          <strong>${escapeHtml(task.title)}</strong>
          <p><span class="source-tag">${escapeHtml(sourceLabel)}</span>${escapeHtml(task.next_action || '暂无下一步说明')}</p>
        </div>
        <div class="task-paper-meta">
          ${isDone ? '' : `<span class="task-due-chip ${getDueDateClass(task)}" data-task-action="edit-due" data-task-id="${task.id}" title="点击修改截止日期">${dueLabel}${task.due_date ? `<button type="button" class="due-clear" data-task-action="clear-due" data-task-id="${task.id}" title="清除截止日期">×</button>` : ''}</span>`}
          ${isDone ? `<span class="completed-time">完成时间：${completedLabel}</span><span class="completed-time">${escapeHtml(sourceLabel)}</span><span class="completed-time">${task.due_date ? `原截止：${task.due_date}` : '无截止日期'}</span>` : ''}
        </div>
      </div>
      <button type="button" class="task-delete-icon" data-task-action="delete" data-task-id="${task.id}" title="删除任务">×</button>
      <span class="drag-handle" aria-hidden="true">⋮⋮</span>
    </article>
  `;
}

function findTask(taskId) {
  return latestTasks.find(task => task.id === taskId);
}

function openInlineTaskEdit(taskId, focusField = 'title') {
  const activeEditor = document.querySelector('.task-paper .is-inline-editing, .task-slip .is-inline-editing');
  if (activeEditor) {
    const activeCard = activeEditor.closest('.task-paper, .task-slip');
    const isSameTask = activeCard?.dataset.taskId === taskId;
    const isSameFieldGroup = focusField === 'due_date' ? activeEditor.classList.contains('task-due-chip') : activeEditor.classList.contains('task-editable-copy');
    if (isSameTask && isSameFieldGroup) return;
    rerenderTaskSurfaces();
    window.setTimeout(() => openInlineTaskEdit(taskId, focusField), 0);
    return;
  }
  const task = findTask(taskId);
  const card = document.querySelector(`[data-task-id="${taskId}"]`);
  if (!task || !card) return;
  if (focusField === 'due_date') return openInlineDueEdit(taskId, task, card);
  openInlineCopyEdit(taskId, task, card, focusField);
}

function openInlineCopyEdit(taskId, task, card, focusField = 'title') {
  const copy = card.querySelector('.task-editable-copy');
  if (!copy || copy.classList.contains('is-inline-editing')) return;
  copy.classList.add('is-inline-editing');
  card.draggable = false;
  copy.innerHTML = `
    <input class="inline-task-title" data-task-inline-field="title" value="${escapeHtml(task.title)}" aria-label="任务标题" />
    <textarea class="inline-task-desc" data-task-inline-field="next_action" aria-label="任务描述">${escapeHtml(task.next_action || '')}</textarea>
  `;
  const target = copy.querySelector(`[data-task-inline-field="${focusField === 'next_action' ? 'next_action' : 'title'}"]`);
  target?.focus();
  moveCaretToEnd(target);
  resizeInlineTextarea(copy.querySelector('.inline-task-desc'));

  const saveWhenLeaving = () => {
    window.setTimeout(() => {
      if (!copy.contains(document.activeElement)) saveInlineTaskCopy(taskId);
    }, 0);
  };
  copy.querySelectorAll('[data-task-inline-field]').forEach((field) => {
    field.addEventListener('blur', saveWhenLeaving);
    field.addEventListener('input', () => {
      if (field.classList.contains('inline-task-desc')) resizeInlineTextarea(field);
    });
    field.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') return rerenderTaskSurfaces();
      if (field.dataset.taskInlineField === 'title' && event.key === 'Enter') {
        event.preventDefault();
        saveInlineTaskCopy(taskId);
      }
      if (field.dataset.taskInlineField === 'next_action' && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        saveInlineTaskCopy(taskId);
      }
    });
  });
}

function moveCaretToEnd(field) {
  if (!field || typeof field.setSelectionRange !== 'function') return;
  const end = field.value.length;
  field.setSelectionRange(end, end);
}

function resizeInlineTextarea(textarea) {
  if (!textarea) return;
  textarea.style.height = 'auto';
  textarea.style.height = `${Math.max(22, textarea.scrollHeight)}px`;
}

function openInlineDueEdit(taskId, task, card) {
  const dueChip = card.querySelector('.task-due-chip');
  if (!dueChip || dueChip.classList.contains('is-inline-editing')) return;
  dueChip.classList.add('is-inline-editing');
  card.draggable = false;
  dueChip.innerHTML = `<input type="date" class="inline-due-input" data-task-inline-date="${taskId}" value="${task.due_date || ''}" aria-label="截止日期" />`;
  const input = dueChip.querySelector('.inline-due-input');
  input?.focus();
  input?.showPicker?.();
  input?.addEventListener('change', () => saveInlineTaskDue(taskId));
  input?.addEventListener('blur', () => saveInlineTaskDue(taskId));
  input?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') return rerenderTaskSurfaces();
    if (event.key === 'Enter') {
      event.preventDefault();
      saveInlineTaskDue(taskId);
    }
  });
}

function rerenderTaskSurfaces() {
  if (latestTodayTasks.length) renderTodayCoreTask(latestTodayTasks);
  rerenderTaskModuleIfOpen();
}

async function saveInlineTaskCopy(taskId) {
  const card = document.querySelector(`[data-task-id="${taskId}"]`);
  if (!card) return;
  if (card.dataset.inlineSaving === 'true') return;
  card.dataset.inlineSaving = 'true';
  const title = card.querySelector('[data-task-inline-field="title"]')?.value.trim();
  const nextAction = card.querySelector('[data-task-inline-field="next_action"]')?.value.trim();
  if (!title) {
    card.dataset.inlineSaving = 'false';
    return setMsg('quickMsg', '任务标题不能为空。');
  }
  const { error } = await supabase
    .from('tasks')
    .update({ title, next_action: nextAction || null })
    .eq('id', taskId)
    .eq('user_id', currentUser.id);
  if (error) return setMsg('quickMsg', error.message);
  setMsg('quickMsg', '任务已更新。');
  await loadTasks();
  rerenderTaskModuleIfOpen();
  await loadModules();
}

async function saveInlineTaskDue(taskId) {
  const card = document.querySelector(`[data-task-id="${taskId}"]`);
  if (!card || card.dataset.inlineSaving === 'true') return;
  card.dataset.inlineSaving = 'true';
  const dueDate = card?.querySelector('[data-task-inline-date]')?.value || null;
  const { error } = await supabase
    .from('tasks')
    .update({ due_date: dueDate })
    .eq('id', taskId)
    .eq('user_id', currentUser.id);
  if (error) return setMsg('quickMsg', error.message);
  setMsg('quickMsg', dueDate ? '截止日期已更新。' : '已清除截止日期。');
  await loadTasks();
  rerenderTaskModuleIfOpen();
  await loadModules();
}

async function clearTaskDueDate(taskId) {
  const { error } = await supabase
    .from('tasks')
    .update({ due_date: null })
    .eq('id', taskId)
    .eq('user_id', currentUser.id);
  if (error) return setMsg('quickMsg', error.message);
  setMsg('quickMsg', '已清除截止日期。');
  await loadTasks();
  rerenderTaskModuleIfOpen();
  await loadModules();
}

async function createTaskFromModule() {
  const panel = document.querySelector('.task-create-card');
  if (!panel) return;
  const agentField = panel.querySelector('[data-task-create-field="agent_text"]');
  if (agentField) return createTaskFromAgentText(agentField);
  const titleField = panel.querySelector('[data-task-create-field="title"]');
  const title = titleField?.value.trim();
  const nextAction = panel.querySelector('[data-task-create-field="next_action"]')?.value.trim();
  const dueDate = panel.querySelector('[data-task-create-field="due_date"]')?.value || null;
  if (!title) {
    titleField?.focus();
    return setMsg('quickMsg', '先写一个任务标题。');
  }
  const { error } = await supabase
    .from('tasks')
    .insert({
      user_id: currentUser.id,
      title,
      next_action: nextAction || null,
      due_date: dueDate,
      status: 'todo',
      module_key: 'tasks'
    });
  if (error) return setMsg('quickMsg', error.message);
  panel.querySelectorAll('[data-task-create-field]').forEach((field) => {
    field.value = '';
  });
  setMsg('quickMsg', '任务已加入待办。');
  await loadTasks();
  rerenderTaskModuleIfOpen();
  await loadModules();
}

async function createTaskFromAgentText(agentField) {
  const rawText = agentField?.value.trim();
  if (!rawText) {
    agentField?.focus();
    return setMsg('quickMsg', '先写一句任务内容。');
  }
  const parsed = parseTaskAgentText(rawText);
  const { error } = await supabase
    .from('tasks')
    .insert({
      user_id: currentUser.id,
      title: parsed.title,
      next_action: parsed.nextAction,
      due_date: parsed.dueDate,
      status: 'todo',
      module_key: 'tasks'
    });
  if (error) return setMsg('quickMsg', error.message);
  agentField.value = '';
  setMsg('quickMsg', parsed.dueDate ? `任务已加入待办，deadline：${parsed.dueDate}` : '任务已加入待办，无截止日期。');
  await loadTasks();
  rerenderTaskModuleIfOpen();
  await loadModules();
}

function parseTaskAgentText(rawText) {
  const dueDate = inferTaskDueDate(rawText);
  const cleaned = rawText
    .replace(/\s+/g, ' ')
    .replace(/^(任务|待办|todo|TODO)[:：\s]*/i, '')
    .trim();
  const title = buildTaskTitleFromText(cleaned);
  return {
    title,
    nextAction: cleaned === title ? null : cleaned,
    dueDate,
  };
}

function buildTaskTitleFromText(text) {
  const withoutDatePrefix = String(text || '')
    .replace(/^(今天|明天|后天|本周|这周|下周|月底|月末|周[一二三四五六日天]|星期[一二三四五六日天])(?:前|之前|晚上|早上|上午|下午)?\s*/, '')
    .replace(/^\d{1,2}[./-]\d{1,2}(?:前|之前)?\s*/, '')
    .trim();
  const firstClause = withoutDatePrefix.split(/[，,。；;\n]/).map(part => part.trim()).find(Boolean) || text.trim();
  return firstClause.length > 28 ? `${firstClause.slice(0, 28)}…` : firstClause || '未命名任务';
}

function inferTaskDueDate(text) {
  const value = String(text || '');
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (/今天|今晚|今早|上午|下午/.test(value)) return formatDateInput(today);
  if (/明天|明早|明晚/.test(value)) return formatDateInput(addDays(today, 1));
  if (/后天/.test(value)) return formatDateInput(addDays(today, 2));
  if (/月底|月末/.test(value)) return formatDateInput(new Date(today.getFullYear(), today.getMonth() + 1, 0));
  const iso = value.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (iso) return formatDateInput(new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])));
  const monthDay = value.match(/(?:^|[^\d])(\d{1,2})[-/.月](\d{1,2})(?:日|号)?/);
  if (monthDay) {
    const date = new Date(today.getFullYear(), Number(monthDay[1]) - 1, Number(monthDay[2]));
    if (date < today) date.setFullYear(date.getFullYear() + 1);
    return formatDateInput(date);
  }
  const weekMatch = value.match(/(?:周|星期)([一二三四五六日天])/);
  if (weekMatch) return formatDateInput(nextWeekdayDate(weekMatch[1], today));
  return null;
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function nextWeekdayDate(label, fromDate = new Date()) {
  const targetMap = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 };
  const target = targetMap[label] ?? 0;
  const base = new Date(fromDate);
  base.setHours(0, 0, 0, 0);
  let diff = target - base.getDay();
  if (diff <= 0) diff += 7;
  return addDays(base, diff);
}

function formatDateInput(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

async function createHealthSuggestedTask(button) {
  const title = button.dataset.taskTitle || '健康行动建议';
  const nextAction = button.dataset.taskDesc || '由健康管理模块生成。';
  button.disabled = true;
  const { error } = await supabase
    .from('tasks')
    .insert({
      user_id: currentUser.id,
      title,
      next_action: nextAction,
      status: 'todo',
      module_key: 'health'
    });
  button.disabled = false;
  if (error) return setMsg('quickMsg', error.message);
  setMsg('quickMsg', `已生成健康任务：${title}`);
  await loadTasks();
  await loadModules();
}

async function handleHealthAction(event) {
  const button = event.target.closest?.('[data-health-action]');
  if (!button) return;
  const action = button.dataset.healthAction;
  event.preventDefault();
  event.stopPropagation();

  if (action === 'select-version') {
    if (button.dataset.healthScope === 'metric') selectedHealthMetricVersion = button.dataset.healthVersion || '';
    if (button.dataset.healthScope === 'movement') selectedHealthMovementVersion = button.dataset.healthVersion || '';
    rerenderHealthModuleIfOpen();
    return;
  }
  if (action === 'delete-log') return deleteHealthLog(button.dataset.healthLogId);
  if (action === 'delete-metric') return deleteHealthMetric(button.dataset.healthMetricId);
  if (action === 'refresh-review') return refreshHealthReview(button);
  if (action === 'dismiss-health-suggestion') {
    localStorage.setItem(healthDismissKey(button.dataset.healthScope || 'action', button.dataset.healthTitle || ''), '1');
    rerenderHealthModuleIfOpen();
    return;
  }
  if (action === 'create-selected-health-tasks') return createSelectedHealthTasks(button);
  if (action === 'clear-health-actions') return clearHealthActions();
}

async function submitHealthAdd(target) {
  const input = document.querySelector(`[data-health-add="${target}"]`);
  const value = input?.value.trim();
  if (!value) return;
  const pendingKey = `${target}:${value}`;
  if (pendingHealthAdds.has(pendingKey)) return;
  pendingHealthAdds.add(pendingKey);
  if (input) input.dataset.saving = 'true';
  if (target === 'movement') return addHealthMovement(value);
  if (target === 'supplement-taking') return addHealthSupplement('taking', value);
  if (target === 'supplement-candidate') return addHealthSupplement('candidate', value);
}

async function addHealthSupplement(kind, name) {
  const normalizedName = normalizeSupplementName(name);
  const target = kind === 'taking' ? 'supplement-taking' : 'supplement-candidate';
  const pendingKey = `${target}:${name}`;
  const { error } = await supabase.from('health_logs').insert({
    user_id: currentUser.id,
    log_type: 'supplement',
    summary: normalizedName,
    logged_at: new Date().toISOString(),
    structured_json: {
      health_section: 'supplement',
      supplement_type: kind,
      name: normalizedName,
      reason: kind === 'taking' ? '手动新增在服用补剂' : '手动新增待补充建议',
    },
  });
  pendingHealthAdds.delete(pendingKey);
  if (error) return setMsg('quickMsg', error.message);
  setMsg('quickMsg', kind === 'taking' ? `已加入在服用：${normalizedName}` : `已加入待补充：${normalizedName}`);
  await loadHealthLogs();
  rerenderHealthModuleIfOpen();
  focusHealthAdd(target);
}

async function addHealthMovement(summary) {
  const pendingKey = `movement:${summary}`;
  const { error } = await supabase.from('health_logs').insert({
    user_id: currentUser.id,
    log_type: 'movement',
    summary,
    logged_at: new Date().toISOString(),
    structured_json: { health_section: 'movement', version: compactDateKey(todayString()) },
  });
  pendingHealthAdds.delete(pendingKey);
  if (error) return setMsg('quickMsg', error.message);
  selectedHealthMovementVersion = compactDateKey(todayString());
  setMsg('quickMsg', '运动代谢记录已新增，健康复盘已同步刷新。');
  await loadHealthLogs();
  rerenderHealthModuleIfOpen();
  focusHealthAdd('movement');
}

function focusHealthAdd(target) {
  window.setTimeout(() => document.querySelector(`[data-health-add="${target}"]`)?.focus(), 0);
}

function handleHealthAddKeydown(event) {
  const input = event.target.closest?.('[data-health-add]');
  if (!input || event.key !== 'Enter' || event.shiftKey) return;
  event.preventDefault();
  submitHealthAdd(input.dataset.healthAdd);
}

async function deleteHealthLog(logId) {
  if (!logId) return;
  const source = document.querySelector(`[data-health-log-id="${logId}"]`)?.closest('.health2-chip, .health2-row, .health2-action');
  source?.classList.add('is-removing');
  latestHealthLogs = latestHealthLogs.filter(row => String(row.id) !== String(logId));
  window.setTimeout(() => rerenderHealthModuleIfOpen(), 120);
  const { error } = await supabase.from('health_logs').delete().eq('id', logId).eq('user_id', currentUser.id);
  if (error) {
    await loadHealthLogs();
    rerenderHealthModuleIfOpen();
    return setMsg('quickMsg', error.message);
  }
  setMsg('quickMsg', '健康记录已删除，复盘已同步刷新。');
  await loadHealthLogs();
}

async function deleteHealthMetric(metricId) {
  if (!metricId) return;
  const source = document.querySelector(`[data-health-metric-id="${metricId}"]`)?.closest('.health2-row');
  source?.classList.add('is-removing');
  latestHealthMetrics = latestHealthMetrics.filter(row => String(row.id) !== String(metricId));
  window.setTimeout(() => rerenderHealthModuleIfOpen(), 120);
  const { error } = await supabase.from('health_metrics').delete().eq('id', metricId).eq('user_id', currentUser.id);
  if (error) {
    await loadHealthMetrics();
    rerenderHealthModuleIfOpen();
    return setMsg('quickMsg', error.message);
  }
  setMsg('quickMsg', '健康指标已删除，复盘已同步刷新。');
  await loadHealthMetrics();
}

async function refreshHealthReview(button) {
  if (button) {
    button.disabled = true;
    button.classList.add('is-refreshing');
  }
  setMsg('quickMsg', '正在重新分析健康复盘...');
  await Promise.all([loadHealthMetrics(), loadHealthLogs(), loadInventory()]);
  healthReviewRefreshCount += 1;
  rerenderHealthModuleIfOpen();
  setMsg('quickMsg', '健康复盘已根据当前数据刷新。');
}

async function createSelectedHealthTasks(button) {
  const checks = [...document.querySelectorAll('[data-health-action-check]:checked')];
  if (!checks.length) return setMsg('quickMsg', '先勾选要生成的行动建议。');
  button.disabled = true;
  const rows = checks.map(check => ({
    user_id: currentUser.id,
    title: check.dataset.taskTitle || '健康行动建议',
    next_action: check.dataset.taskDesc || '由健康管理模块生成。',
    status: 'todo',
    module_key: 'health',
  }));
  const { error } = await supabase.from('tasks').insert(rows);
  button.disabled = false;
  if (error) return setMsg('quickMsg', error.message);
  setMsg('quickMsg', `已生成 ${rows.length} 条健康任务。`);
  await loadTasks();
  await loadModules();
}

function clearHealthActions() {
  const actionTitles = [...document.querySelectorAll('[data-health-scope="action"][data-health-title]')]
    .map(item => item.dataset.healthTitle)
    .filter(Boolean);
  actionTitles.forEach(title => localStorage.setItem(healthDismissKey('action', title), '1'));
  setMsg('quickMsg', actionTitles.length ? `已清空 ${actionTitles.length} 条行动建议。` : '当前没有可清空的行动建议。');
  rerenderHealthModuleIfOpen();
}

async function handleHealthUpload(event) {
  const input = event.target.closest?.('[data-health-upload="ocr"]');
  if (!input?.files?.length) return;
  const files = [...input.files];
  const rows = files.map(file => ({
    user_id: currentUser.id,
    log_type: 'ocr_upload',
    summary: `待 OCR：${file.name}`,
    logged_at: new Date().toISOString(),
    structured_json: {
      health_section: 'ocr_upload',
      file_name: file.name,
      file_type: file.type || 'unknown',
      file_size: file.size,
      ocr_status: 'pending_agent',
      note: '文件内容未上传云端；当前先登记为待 OCR 队列，后续由本地 Agent 读取文件或重新上传后识别。',
    },
  }));
  const { error } = await supabase.from('health_logs').insert(rows);
  input.value = '';
  if (error) return setMsg('quickMsg', error.message);
  setMsg('quickMsg', `已登记 ${rows.length} 个待 OCR 文件，连接 Agent 后处理。`);
  await loadHealthLogs();
  rerenderHealthModuleIfOpen();
}

function rerenderHealthModuleIfOpen() {
  const title = $('modulePageTitle')?.textContent || '';
  if (!$('modulePage')?.classList.contains('hidden') && title === '健康管理') {
    $('modulePageBody').innerHTML = renderHealthModule();
  }
}

async function deleteTask(taskId, sourceElement) {
  const card = sourceElement?.closest?.('.task-paper, .task-slip') || document.querySelector(`[data-task-id="${taskId}"]`);
  card?.classList.add('is-removing');
  if (card) await new Promise(resolve => setTimeout(resolve, 260));
  const { error } = await supabase
    .from('tasks')
    .delete()
    .eq('id', taskId)
    .eq('user_id', currentUser.id);
  if (error) {
    card?.classList.remove('is-removing');
    return setMsg('quickMsg', error.message);
  }
  ['important', 'todo', 'done'].forEach(zone => removeTaskFromOrder(zone, taskId));
  await loadTasks();
  rerenderTaskModuleIfOpen();
  await loadModules();
}

function sortTasksForModule(tasks, zone) {
  const order = getTaskOrder(zone);
  const orderIndex = new Map(order.map((id, index) => [id, index]));
  if (order.length) {
    return [...tasks].sort((a, b) => {
      const aIndex = orderIndex.has(a.id) ? orderIndex.get(a.id) : 9999;
      const bIndex = orderIndex.has(b.id) ? orderIndex.get(b.id) : 9999;
      if (aIndex !== bIndex) return aIndex - bIndex;
      return defaultTaskSort(a, b, zone);
    });
  }
  return [...tasks].sort((a, b) => defaultTaskSort(a, b, zone));
}

function getDueDateClass(task) {
  if (!task.due_date) return '';
  const days = daysUntil(task.due_date);
  if (days < 0) return 'due-chip due-overdue';
  if (days <= 3) return 'due-chip due-soon';
  return '';
}

function defaultTaskSort(a, b, zone) {
  if (zone === 'done') return new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at);
  const dueDiff = taskDueSortValue(a) - taskDueSortValue(b);
  if (dueDiff !== 0) return dueDiff;
  return compareTaskCreatedAt(a, b);
}

function taskDueSortValue(task) {
  return task.due_date ? new Date(`${task.due_date}T00:00:00`).getTime() : Number.MAX_SAFE_INTEGER;
}

function getTaskOrder(zone) {
  try {
    return JSON.parse(localStorage.getItem(taskOrderStorageKey(zone)) || '[]');
  } catch (_error) {
    return [];
  }
}

function taskOrderStorageKey(zone) {
  return `personal_sop_task_order_${currentUser?.id || 'anonymous'}_${zone}`;
}

function saveTaskOrder(zone, ids) {
  localStorage.setItem(taskOrderStorageKey(zone), JSON.stringify(ids));
}

function removeTaskFromOrder(zone, taskId) {
  saveTaskOrder(zone, getTaskOrder(zone).filter(id => id !== taskId));
}

function focusTaskGroup(scope = 'all') {
  document.querySelectorAll('[data-task-focus]').forEach(button => button.classList.toggle('is-active', button.dataset.taskFocus === scope));
  document.querySelectorAll('.task-paper.is-highlighted').forEach(item => item.classList.remove('is-highlighted'));
  const todoCards = [...document.querySelectorAll('[data-task-list="todo"] .task-paper, [data-task-list="important"] .task-paper')];
  let matches = [];
  if (scope === 'all') matches = todoCards;
  if (scope === 'today') matches = todoCards.filter(card => isDueToday(findTask(card.dataset.taskId) || {}));
  if (scope === 'overdue') matches = todoCards.filter(card => {
    const task = findTask(card.dataset.taskId);
    return task?.due_date && daysUntil(task.due_date) < 0;
  });
  if (scope === 'health' || scope === 'inventory') matches = todoCards.filter(card => findTask(card.dataset.taskId)?.module_key === scope);
  matches.forEach(card => card.classList.add('is-highlighted'));
  (matches[0] || document.querySelector('[data-task-list="todo"]'))?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (!matches.length) setMsg('quickMsg', '当前没有匹配的任务。');
}

function switchDonePanel(panel = 'search') {
  document.querySelectorAll('[data-done-panel]').forEach(node => node.classList.toggle('is-active', node.dataset.donePanel === panel));
  document.querySelectorAll('[data-done-panel-button]').forEach(button => button.classList.toggle('is-active', button.dataset.donePanelButton === panel));
}

function setDoneFilter(type, value) {
  const drawer = document.querySelector('.done-drawer');
  if (!drawer) return;
  if (type === 'keyword') drawer.dataset.doneKeyword = value || '';
  if (type === 'month') {
    drawer.dataset.doneMonth = value || 'all';
    document.querySelectorAll('[data-done-month]').forEach(button => button.classList.toggle('is-active', button.dataset.doneMonth === drawer.dataset.doneMonth));
  }
  if (type === 'flow') {
    drawer.dataset.doneFlow = value || 'all';
    document.querySelectorAll('[data-done-flow]').forEach(button => button.classList.toggle('is-active', button.dataset.doneFlow === drawer.dataset.doneFlow));
  }
  applyDoneFilters();
}

function applyDoneFilters() {
  const drawer = document.querySelector('.done-drawer');
  if (!drawer) return;
  const keyword = normalizeFilterText(drawer.dataset.doneKeyword || document.querySelector('[data-done-search]')?.value || '');
  const month = drawer.dataset.doneMonth || 'all';
  const flow = drawer.dataset.doneFlow || 'all';
  let visibleCount = 0;
  document.querySelectorAll('[data-task-list="done-preview"] .task-paper').forEach(item => {
    const text = normalizeFilterText(`${item.dataset.doneTitle || ''} ${item.textContent || ''}`);
    const keywordMatched = !keyword || text.includes(keyword);
    const monthMatched = month === 'all' || item.dataset.doneMonth === month;
    const flowMatched = flow === 'all' || item.dataset.doneFlow === flow;
    const visible = keywordMatched && monthMatched && flowMatched;
    item.classList.toggle('is-filter-hidden', !visible);
    if (visible) visibleCount += 1;
  });
  const resultText = `当前显示 ${visibleCount} 条已办记录`;
  const result = document.querySelector('[data-done-result]');
  if (result) result.textContent = resultText;
  const monthResult = document.querySelector('[data-done-month-result]');
  if (monthResult) monthResult.textContent = month === 'all' ? `全部月份 · ${resultText}` : `${month} · ${resultText}`;
  const flowResult = document.querySelector('[data-done-flow-result]');
  if (flowResult) flowResult.textContent = flow === 'all' ? `全部模块 · ${resultText}` : `当前模块 · ${resultText}`;
  document.querySelector('[data-done-empty]')?.classList.toggle('is-visible', visibleCount === 0);
}

function normalizeFilterText(value) {
  return String(value || '').toLowerCase().replace(/\s+/g, '');
}

async function toggleTaskDone(taskId, isDone) {
  const task = findTask(taskId);
  const wasDone = task?.status === 'done';
  if (isDone) removeTaskFromOrder('important', taskId);
  const { error } = await supabase
    .from('tasks')
    .update({ status: isDone ? 'done' : 'todo' })
    .eq('id', taskId)
    .eq('user_id', currentUser.id);
  if (error) return setMsg('quickMsg', error.message);
  let effectTip = '';
  if (isDone && !wasDone && task) {
    const effect = await applyTaskCompletionEffects(task);
    if (effect?.message) effectTip = effect.message;
  }
  await Promise.all([
    loadTasks(),
    loadInventory(),
    loadHealthMetrics(),
    loadHealthLogs(),
    loadLifeSops(),
    loadFinanceRecords(),
    loadLearningRecords(),
    loadRelationships(),
    loadDecisions(),
    loadReviews(),
  ]);
  rerenderTaskModuleIfOpen();
  await loadModules();
  if (effectTip) setMsg('quickMsg', effectTip);
}

async function applyTaskCompletionEffects(task) {
  const effects = buildTaskCompletionEffects(task);
  if (!effects.length) return null;

  const messages = [];
  for (const effect of effects) {
    const alreadyApplied = await hasTaskCompletionEffect(task.id, effect.type);
    if (alreadyApplied) continue;
    const result = await applyTaskCompletionEffect(task, effect);
    if (!result) continue;
    await logTaskCompletionEffect(task, effect.type, result);
    messages.push(result.message);
  }
  if (!messages.length) return { message: '任务已完成；相关联动此前已处理，未重复写入。' };
  return { message: `任务已完成；${messages.join('；')}` };
}

function buildTaskCompletionEffects(task) {
  const effects = [];
  const inventoryEffect = parseInventoryEffectFromTask(task);
  if (inventoryEffect) effects.push({ type: 'inventory_add', payload: inventoryEffect });
  const financeEffect = parseFinanceEffectFromTask(task);
  if (financeEffect) effects.push({ type: 'finance_record', payload: financeEffect });
  const healthEffect = parseHealthEffectFromTask(task);
  if (healthEffect) effects.push({ type: 'health_log', payload: healthEffect });
  const learningEffect = parseLearningEffectFromTask(task);
  if (learningEffect) effects.push({ type: 'learning_log', payload: learningEffect });
  const relationshipEffect = parseRelationshipEffectFromTask(task);
  if (relationshipEffect) effects.push({ type: 'relationship_event', payload: relationshipEffect });
  const decisionEffect = parseDecisionEffectFromTask(task);
  if (decisionEffect) effects.push({ type: 'decision_event', payload: decisionEffect });
  effects.push({ type: 'review_task_completion', payload: { summary: `${task.title} 已完成`, module_key: task.module_key || 'tasks' } });
  return effects;
}

async function applyTaskCompletionEffect(task, effect) {
  if (effect.type === 'inventory_add') {
    const result = await addInventoryFromTask(task, effect.payload);
    return result ? { ...result, message: `更新库存：${result.name} +${result.quantity}${result.unit || ''}` } : null;
  }
  if (effect.type === 'finance_record') return addFinanceRecordFromTask(task, effect.payload);
  if (effect.type === 'health_log') return addHealthLogFromTask(task, effect.payload);
  if (effect.type === 'learning_log') return addLearningLogFromTask(task, effect.payload);
  if (effect.type === 'review_task_completion') return addReviewFromTask(task, effect.payload);
  return logModuleInteractionFromTask(task, effect);
}

function parseInventoryEffectFromTask(task) {
  const text = `${task.title || ''} ${task.next_action || ''}`.trim();
  if (!/(买|购买|补货|采购|入手|下单|囤|添置)/.test(text)) return null;
  if (/(不要买|别买|取消购买|不买)/.test(text)) return null;

  const quantityMatch = text.match(/(?:-|—|–|\s|，|,|：|:)?(\d+(?:\.\d+)?)\s*(盒|片|包|瓶|支|袋|罐|个|件|小包|张|套|组|板|粒|颗|枚)/)
    || text.match(/(一|二|两|三|四|五|六|七|八|九|十)\s*(盒|片|包|瓶|支|袋|罐|个|件|小包|张|套|组|板|粒|颗|枚)/);
  const quantity = quantityMatch ? normalizeChineseNumber(quantityMatch[1]) : 1;
  const unit = quantityMatch?.[2] || inferUnitFromText(text) || '件';
  if (!Number.isFinite(quantity) || quantity <= 0) return null;

  const itemName = inferCompletionItemName(text, quantityMatch?.[0] || '');
  if (!itemName) return null;
  return {
    name: itemName,
    quantity,
    unit,
    category: inferInventoryCategory(itemName),
    shelfName: inferInventoryShelf(itemName),
  };
}

function normalizeChineseNumber(value) {
  const numeric = Number(value);
  if (Number.isFinite(numeric)) return numeric;
  const map = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  return map[value] || 1;
}

function inferUnitFromText(text) {
  const unitMatch = text.match(/(小包|大盒|小罐|盒|片|包|瓶|支|袋|罐|个|件|张|套|组|板|粒|颗|枚|管|克|毫升|千克|抽|只|条|款|ml|ML|g|kg)/);
  return unitMatch?.[1] || '';
}

function inferCompletionItemName(text, quantityText) {
  let cleaned = text
    .replace(/^(任务|待办|今天|今晚|明天|需要|准备|记得|帮我|去|要)[:：\s]*/g, '')
    .replace(/(完成|处理|一下|回来|到家|之后|后).*/g, '')
    .replace(/(购买|买|补货|采购|入手|下单|囤|添置)/g, '')
    .replace(quantityText, '')
    .replace(/[-—–_:：,，。]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  cleaned = cleaned.replace(/^(一些|一点|一个|一份|的)/, '').trim();
  const tokens = cleaned.split(' ').filter(Boolean);
  return (tokens[0] || cleaned).slice(0, 40);
}

function inferInventoryCategory(itemName = '') {
  if (/药|补剂|维生素|鱼油|益生菌|镁|肌醇/.test(itemName)) return '药品/补剂';
  if (/面膜|护手霜|洗发水|护肤|精华|乳液|面霜/.test(itemName)) return '护肤/护理';
  if (/手纸|卫生纸|抽纸|纸巾|纸/.test(itemName)) return '日用品/纸品';
  if (/猫|狗|宠物|猫砂|狗粮|猫粮/.test(itemName)) return '宠物用品';
  return '日用品';
}

function inferInventoryShelf(itemName = '') {
  if (/面膜/.test(itemName)) return '面膜货架';
  if (/药|补剂|维生素|鱼油|益生菌|镁|肌醇/.test(itemName)) return '药品/补剂货架';
  if (/手纸|卫生纸|抽纸|纸巾|纸/.test(itemName)) return '纸品货架';
  if (/猫|狗|宠物|猫砂|狗粮|猫粮/.test(itemName)) return '宠物用品货架';
  return '日用品货架';
}

function taskText(task) {
  return `${task.title || ''} ${task.next_action || ''}`.trim();
}

function parseFinanceEffectFromTask(task) {
  const text = taskText(task);
  if (!/(账单|订阅|缴费|支付|还款|报销|预算|保险|投资|支出|消费)/.test(text)) return null;
  const amount = Number(text.match(/(\d+(?:\.\d+)?)\s*(?:元|块|CNY|RMB)/i)?.[1] || 0) || null;
  return { title: task.title, record_type: /报销/.test(text) ? 'reimbursement' : /订阅/.test(text) ? 'subscription' : /账单|缴费|支付|还款/.test(text) ? 'bill' : 'expense', amount, notes: `由任务完成自动记录：${text}` };
}

function parseHealthEffectFromTask(task) {
  const text = taskText(task);
  if (!/(体检|复查|用药|补剂|运动|睡眠|医美|护理|就医|医院|症状|恢复)/.test(text)) return null;
  return { log_type: /运动/.test(text) ? 'exercise' : /睡眠/.test(text) ? 'sleep' : /用药|补剂/.test(text) ? 'medication' : 'task_completion', summary: `${task.title} 已完成`, raw_text: text };
}

function parseLearningEffectFromTask(task) {
  const text = taskText(task);
  if (!/(学习|复习|阅读|雅思|课程|笔记|背单词|书|考试)/.test(text)) return null;
  return { title: `${task.title} 已完成`, content: text };
}

function parseRelationshipEffectFromTask(task) {
  const text = taskText(task);
  if (!/(生日|纪念日|礼物|沟通|拜访|朋友|家人|宠物|圆圆|团团|甜甜|疫苗)/.test(text)) return null;
  return { module: 'relationships', summary: `${task.title} 已完成`, raw_text: text };
}

function parseDecisionEffectFromTask(task) {
  const text = taskText(task);
  if (!/(决策|决定|选择|备选|验证|复盘|方案)/.test(text)) return null;
  return { module: 'decisions', summary: `${task.title} 已完成`, raw_text: text };
}

async function hasTaskCompletionEffect(taskId, effectType) {
  if (localStorage.getItem(taskCompletionEffectKey(taskId, effectType))) return true;
  const { data, error } = await supabase
    .from('agent_events')
    .select('id')
    .eq('user_id', currentUser.id)
    .eq('event_type', 'task_completion_effect_applied')
    .eq('payload->>task_id', taskId)
    .eq('payload->>effect_type', effectType)
    .limit(1);
  if (error) {
    console.warn('check task completion effect failed', error);
    return false;
  }
  return Boolean(data?.length);
}

function taskCompletionEffectKey(taskId, effectType) {
  return `personal_sop_task_effect_${currentUser?.id || 'anonymous'}_${taskId}_${effectType}`;
}

async function addInventoryFromTask(task, effect) {
  const { data: existingItems, error: findError } = await supabase
    .from('items')
    .select('*')
    .eq('user_id', currentUser.id)
    .eq('name', effect.name)
    .limit(1);
  if (findError) {
    setMsg('quickMsg', findError.message);
    return null;
  }

  let item = existingItems?.[0];
  if (!item) {
    const { data: createdItems, error: itemError } = await supabase
      .from('items')
      .insert({
        user_id: currentUser.id,
        name: effect.name,
        category: effect.category,
        shelf_name: effect.shelfName,
        unit: effect.unit,
        notes: `由任务完成自动增加：${task.title}`,
      })
      .select('*')
      .single();
    if (itemError) {
      setMsg('quickMsg', itemError.message);
      return null;
    }
    item = createdItems;
  }

  const { data: batch, error: batchError } = await supabase
    .from('inventory_batches')
    .insert({
      user_id: currentUser.id,
      item_id: item.id,
      quantity: effect.quantity,
      status: 'normal',
      source_event_id: task.source_event_id || null,
    })
    .select('*')
    .single();
  if (batchError) {
    setMsg('quickMsg', batchError.message);
    return null;
  }

  return { ...effect, item_id: item.id, batch_id: batch.id, task_id: task.id };
}

async function addFinanceRecordFromTask(task, effect) {
  const { data, error } = await supabase
    .from('finance_records')
    .insert({
      user_id: currentUser.id,
      record_type: effect.record_type,
      title: effect.title,
      amount: effect.amount,
      occurred_on: todayString(),
      notes: effect.notes,
    })
    .select('*')
    .single();
  if (error) {
    console.warn('finance task completion effect failed', error);
    return null;
  }
  return { finance_record_id: data.id, module: 'finance', title: effect.title, message: '已记录财务事项' };
}

async function addHealthLogFromTask(task, effect) {
  const { data, error } = await supabase
    .from('health_logs')
    .insert({
      user_id: currentUser.id,
      log_type: effect.log_type,
      summary: effect.summary,
      structured_json: { source: 'task_completion', task_id: task.id, raw_text: effect.raw_text },
      source_event_id: task.source_event_id || null,
    })
    .select('*')
    .single();
  if (error) {
    console.warn('health task completion effect failed', error);
    return null;
  }
  return { health_log_id: data.id, module: 'health', title: effect.summary, message: '已记录健康事项' };
}

async function addLearningLogFromTask(task, effect) {
  const { data, error } = await supabase
    .from('knowledge_cards')
    .insert({
      user_id: currentUser.id,
      title: effect.title,
      card_type: 'task_completion',
      content: effect.content,
      source: 'task_completion',
    })
    .select('*')
    .single();
  if (error) {
    console.warn('learning task completion effect failed', error);
    return null;
  }
  return { knowledge_card_id: data.id, module: 'learning', title: effect.title, message: '已记录学习事项' };
}

async function addReviewFromTask(task, effect) {
  const { data, error } = await supabase
    .from('reviews')
    .insert({
      user_id: currentUser.id,
      period: 'task_completion',
      module_key: effect.module_key,
      actual: effect.summary,
      next_adjustment: '',
    })
    .select('*')
    .single();
  if (error) {
    console.warn('review task completion effect failed', error);
    return null;
  }
  return { review_id: data.id, module: 'reviews', title: effect.summary, message: '已进入复盘记录' };
}

async function logModuleInteractionFromTask(task, effect) {
  const { error } = await supabase.from('agent_events').insert({
    user_id: currentUser.id,
    source_agent: 'frontend-task-completion',
    event_type: 'module_interaction_pending',
    payload: {
      task_id: task.id,
      effect_type: effect.type,
      ...effect.payload,
    },
    status: 'processed',
    processed_at: new Date().toISOString(),
  });
  if (error) {
    console.warn('module interaction event failed', error);
    return null;
  }
  return { module: effect.payload.module, title: effect.payload.summary, message: `已记录${moduleDisplayName(effect.payload.module)}联动` };
}

function todayString() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function moduleDisplayName(moduleKey) {
  return moduleSeeds.find(([key]) => key === moduleKey)?.[1] || '模块';
}

async function logTaskCompletionEffect(task, effectType, result) {
  localStorage.setItem(taskCompletionEffectKey(task.id, effectType), '1');
  const { error } = await supabase.from('agent_events').insert({
    user_id: currentUser.id,
    source_agent: 'frontend-task-completion',
    event_type: 'task_completion_effect_applied',
    payload: {
      task_id: task.id,
      effect_type: effectType,
      result,
      task_title: task.title,
    },
    status: 'processed',
    processed_at: new Date().toISOString(),
  });
  if (error) console.warn('log task completion effect failed', error);
}

function rerenderTaskModuleIfOpen() {
  const title = $('modulePageTitle')?.textContent || '';
  if (!$('modulePage')?.classList.contains('hidden') && title === '个人任务') {
    const moduleState = latestModuleStates.find(row => row.module_key === 'tasks') || { module_key: 'tasks', module_name: '个人任务' };
    $('modulePageBody').innerHTML = renderTasksModule(moduleState);
  }
}

function handleTaskToggle(event) {
  const taskId = event.target.dataset.taskToggle;
  if (!taskId) return;
  toggleTaskDone(taskId, event.target.checked);
}

function handleTaskCheckClick(event) {
  const check = event.target.closest?.('.task-check');
  if (!check) return;
  const input = check.querySelector('[data-task-toggle]');
  if (!input) return;
  event.preventDefault();
  event.stopPropagation();
  const nextChecked = !input.checked;
  input.checked = nextChecked;
  toggleTaskDone(input.dataset.taskToggle, nextChecked);
}

function handleTaskAction(event) {
  const button = event.target.closest?.('[data-task-action]');
  if (!button) return;
  const taskId = button.dataset.taskId;
  const action = button.dataset.taskAction;
  if (!action) return;
  event.preventDefault();
  event.stopPropagation();

  if (action === 'create-task') return createTaskFromModule();
  if (action === 'create-health-task') return createHealthSuggestedTask(button);
  if (!taskId) return;
  if (action === 'edit' || action === 'edit-due') return openInlineTaskEdit(taskId, action === 'edit-due' ? 'due_date' : 'title');
  if (action === 'clear-due') return clearTaskDueDate(taskId);
  if (action === 'delete') return deleteTask(taskId, button);
}

let draggedTaskId = '';

function handleTaskDragStart(event) {
  const item = event.target.closest?.('.task-paper');
  if (!item) return;
  if (event.target.closest?.('[data-task-action], .is-inline-editing, .task-check')) {
    event.preventDefault();
    return;
  }
  draggedTaskId = item.dataset.taskId;
  item.classList.add('dragging');
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', draggedTaskId);
}

function handleTaskDragOver(event) {
  const list = event.target.closest?.('[data-task-list]');
  if (!list || !draggedTaskId) return;
  event.preventDefault();
  const dragging = document.querySelector(`[data-task-id="${draggedTaskId}"]`);
  if (!dragging) return;
  list.querySelector('.task-drop-empty')?.remove();
  dragging.dataset.taskZone = list.dataset.taskList;
  const afterElement = getTaskDragAfterElement(list, event.clientY);
  if (afterElement == null) list.appendChild(dragging);
  else list.insertBefore(dragging, afterElement);
}

function handleTaskDrop(event) {
  const list = event.target.closest?.('[data-task-list]');
  if (!list || !draggedTaskId) return;
  event.preventDefault();
  saveTaskOrderFromList(list);
}

function handleTaskDragEnd(event) {
  event.target.closest?.('.task-paper')?.classList.remove('dragging');
  document.querySelectorAll('[data-task-list]').forEach(saveTaskOrderFromList);
  rerenderTaskModuleIfOpen();
  draggedTaskId = '';
}

function getTaskDragAfterElement(list, y) {
  const items = [...list.querySelectorAll('.task-paper:not(.dragging)')];
  return items.reduce((closest, child) => {
    const box = child.getBoundingClientRect();
    const offset = y - box.top - box.height / 2;
    if (offset < 0 && offset > closest.offset) return { offset, element: child };
    return closest;
  }, { offset: Number.NEGATIVE_INFINITY, element: null }).element;
}

function saveTaskOrderFromList(list) {
  const zone = list.dataset.taskList;
  if (!zone) return;
  const ids = [...list.querySelectorAll('.task-paper')].map(item => item.dataset.taskId).filter(Boolean);
  saveTaskOrder(zone, ids);
}

function formatDateTime(value) {
  if (!value) return '未记录';
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}

function renderTaskRow(row) {
  return `
    <div class="row">
      <div class="row-title">${escapeHtml(row.title)}</div>
      <div class="row-meta">${escapeHtml(row.module_key || '未归类')} · ${escapeHtml(row.status || 'todo')} · ${row.due_date || '无截止日期'}</div>
    </div>
  `;
}

function isDueToday(task) {
  if (!task.due_date) return false;
  return daysUntil(task.due_date) === 0;
}

function daysUntil(dateString) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dueDate = new Date(`${dateString}T00:00:00`);
  return Math.ceil((dueDate - today) / 86400000);
}

async function loadInventory() {
  const { data, error, count } = await supabase
    .from('items')
    .select('*, inventory_batches(*)', { count: 'exact' })
    .eq('user_id', currentUser.id)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) console.warn(error);
  latestInventoryItems = (data || []).filter(item => !isQaTestArtifact(item));
  latestInventoryCount = latestInventoryItems.length;
}

function renderInventoryShelves(items) {
  const shelves = groupInventoryShelves(items);
  if (!Object.keys(shelves).length) {
    return '<div class="inventory-empty paper-empty">货架暂无物品。</div>';
  }
  return Object.entries(shelves).map(([shelf, shelfItems]) => renderInventoryShelf(shelf, shelfItems)).join('');
}

function renderInventoryModule(items) {
  return `    <section class="inventory-page">
      <section class="paper-card inventory-hero">
        <div class="inventory-input-card">
          <textarea id="inventoryQuickInput" class="inventory-input inventory-textarea" data-inventory-input rows="3" placeholder="例：买了 5 片可复美面膜，放浴室柜；也可以直接粘贴 1. 2. 3. 这样的整份库存清单"></textarea>
          <button id="inventoryVoiceBtn" class="voice-icon-btn" type="button" data-inventory-voice aria-label="语音输入">🎙️</button>
          <label id="inventoryCameraBtn" class="camera-icon-btn" aria-label="拍照上传" title="拍照上传">📷<input class="hidden" type="file" accept="image/*,.pdf" data-inventory-photo /></label>
        </div>
        ${renderInventoryRiskSummary(items)}
        <p id="inventoryMsg" class="inventory-toast" data-inventory-msg></p>
      </section>
      <section class="paper-card inventory-section">
        <div class="section-head"><div><p class="eyebrow">Shelves</p><h2>物品货架</h2></div></div>
        <div class="inventory-shelf-case">${renderInventoryShelves(items)}</div>
      </section>
    </section>`;
}

function renderInventoryRiskSummary(items) {
  const lowStock = items.filter(isInventoryLowStock);
  const expiring = getInventoryExpiryAlerts(30);
  const restock = items.filter(item => getInventoryTotal(item) <= 0);
  return `    <div class="inventory-risk-strip" aria-label="库存提醒">
      <span class="risk-pill is-low"><b>低库存</b>${escapeHtml(lowStock[0]?.name || '暂无')}</span>
      <span class="risk-pill is-warn"><b>待补货</b>${escapeHtml(restock[0]?.name || '暂无')}</span>
      <span class="risk-pill"><b>临期</b>${expiring[0] ? escapeHtml(expiring[0].name) + ' ' + expiring[0].days + '天' : '暂无'}</span>
    </div>`;
}

function groupInventoryShelves(items) {
  return items.reduce((shelves, item) => {
    const shelf = item.shelf_name || inferInventoryShelf(item.name || '') || item.category || '未分类货架';
    if (!shelves[shelf]) shelves[shelf] = [];
    shelves[shelf].push(item);
    return shelves;
  }, {});
}

function renderInventoryShelf(shelfName, shelfItems) {
  const displayItems = mergeInventoryDisplayItems(shelfItems);
  const totalText = getShelfTotalText(displayItems);
  const location = getInventoryLocation(displayItems[0] || {});
  return `    <section class="shelf-unit">
      <div class="shelf-head"><div class="shelf-title"><h3>${escapeHtml(shelfName)}</h3><span>${escapeHtml(location)} · ${escapeHtml(totalText)}</span></div></div>
      <div class="shelf-board" aria-label="${escapeHtml(shelfName)}">${displayItems.map(renderInventoryShelfItem).join('')}</div>
    </section>`;
}

function mergeInventoryDisplayItems(items) {
  const mergedByKey = new Map();
  items.forEach(item => {
    const key = getInventoryDisplayMergeKey(item);
    const existing = mergedByKey.get(key);
    if (!existing) {
      mergedByKey.set(key, { ...item, inventory_batches: [...(item.inventory_batches || [])], merged_item_ids: [item.id].filter(Boolean), merged_count: 1 });
      return;
    }
    existing.inventory_batches = [...(existing.inventory_batches || []), ...(item.inventory_batches || [])];
    existing.merged_item_ids = [...(existing.merged_item_ids || []), item.id].filter(Boolean);
    existing.merged_count = (existing.merged_count || 1) + 1;
    existing.brand = existing.brand || item.brand;
    existing.category = existing.category || item.category;
    existing.effect = existing.effect || item.effect;
    existing.spec = existing.spec || item.spec;
    existing.notes = existing.notes || item.notes;
  });
  return [...mergedByKey.values()];
}

function getInventoryDisplayMergeKey(item) {
  const shelf = item.shelf_name || inferInventoryShelf(item.name || '') || item.category || '未分类货架';
  const unit = item.unit || '';
  const name = normalizeInventoryDisplayName(item.name || '');
  return `${shelf}::${name}::${unit}`;
}

function normalizeInventoryDisplayName(name = '') {
  return String(name || '')
    .replace(/\s+/g, '')
    .replace(/[（）()【】\[\]「」『』]/g, '')
    .replace(/[·•・]/g, '')
    .trim()
    .toLowerCase();
}

function renderInventoryShelfItem(item) {
  const total = getInventoryTotal(item);
  const status = getInventoryStatus(item);
  const shape = getInventoryShape(item);
  const mergedCount = Number(item.merged_count || 1);
  const draggable = mergedCount > 1 ? 'false' : 'true';
  const mergeTip = mergedCount > 1 ? ` title="已合并 ${mergedCount} 条相同产品记录" data-inventory-merged-count="${mergedCount}"` : '';
  return `    <article class="shelf-item ${status.className}" draggable="${draggable}" data-inventory-item-id="${escapeHtml(item.id || '')}"${mergeTip}>
      <div class="shelf-object ${shape}"><small>${escapeHtml(getInventoryBrand(item))}</small><strong>${escapeHtml(item.name || '未命名物品')}</strong></div>
      <div class="shelf-count">${total}${escapeHtml(item.unit || '')}</div>
      <div class="shelf-status ${status.className}">${escapeHtml(status.label)}</div>
    </article>`;
}

function getShelfTotalText(items) {
  const units = [...new Set(items.map(item => String(item.unit || '件').trim() || '件'))];
  if (units.length > 1) return `共${items.length}类 · 多单位`;
  const total = items.reduce((sum, item) => sum + getInventoryTotal(item), 0);
  return `${total}${units[0] || '件'}`;
}

function getInventoryShape(item) {
  const text = `${item.name || ''} ${item.category || ''} ${item.unit || ''}`;
  if (/补剂|药|维生素|鱼油|镁|D3|K2|瓶|粒|颗/i.test(text)) return 'bottle';
  if (/洗面奶|护手霜|牙膏|支|管|tube/i.test(text)) return 'tube';
  return 'pack';
}

function getInventoryTotal(item) {
  return (item.inventory_batches || []).reduce((sum, batch) => sum + Number(batch.quantity || 0), 0);
}

function getInventoryStatus(item) {
  const total = getInventoryTotal(item);
  const batches = item.inventory_batches || [];
  const expiringBatch = batches.find(batch => batch.expiry_date && daysUntil(batch.expiry_date) >= 0 && daysUntil(batch.expiry_date) <= 30);
  const expiredBatch = batches.find(batch => batch.expiry_date && daysUntil(batch.expiry_date) < 0);
  if (expiredBatch) return { label: '已过期', className: 'is-expired' };
  if (expiringBatch) return { label: `${daysUntil(expiringBatch.expiry_date)}天临期`, className: 'is-warn' };
  if (total <= 0) return { label: '待补货', className: 'is-warn' };
  if (isInventoryLowStock(item)) return { label: '低库存', className: 'is-low' };
  return { label: getInventoryLocation(item), className: '' };
}

function isInventoryLowStock(item) {
  const total = getInventoryTotal(item);
  const unit = item.unit || '';
  if (total <= 0) return false;
  if (/片|小包|张|粒|颗|枚/.test(unit)) return total <= 5;
  return total <= 1;
}

function getInventoryLocation(item) {
  const batches = item.inventory_batches || [];
  return batches.find(batch => batch.location)?.location || item.default_location || item.location || item.shelf_name || '未标位置';
}

function getInventoryBrand(item) {
  const storedBrand = String(item.brand || '').trim();
  if (storedBrand && !/^(未填品牌|未知品牌|待确认|品牌待确认)$/.test(storedBrand)) return storedBrand;
  return inferInventoryBrand(item.name || '') || '未填品牌';
}

function getInventorySpec(item) {
  return item.effect || item.spec || item.category || item.notes || '暂无功效/规格';
}

function parseInventoryEntry(rawText) {
  const text = normalizeInventoryLine(rawText);
  if (!text) return null;
  const quantityInfo = findInventoryQuantity(text);
  const quantity = quantityInfo?.quantity || 1;
  const unit = quantityInfo?.unit || inferUnitFromText(text) || '件';
  const expiryDate = parseInventoryExpiryDate(text);
  let name = inferInventoryNameFromLine(text, quantityInfo?.raw || '');
  name = name
    .replace(/^(我|又|刚|已经|大概|大约|里面|还有|库存|记录|新增|增加|补充|了)+/g, '')
    .replace(/(过期|到期|保质期|效期).*/g, '')
    .replace(/(大概|大约|约)?\d+(\.\d+)?\s*(盒|片|包|瓶|支|袋|罐|个|件|小包|张|套|组|板|粒|颗|枚)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!name) return null;
  return {
    name: name.slice(0, 40),
    brand: inferInventoryBrand(name),
    quantity,
    unit,
    expiryDate,
    category: inferInventoryCategory(name),
    shelfName: inferShelfFromInventoryLine(text, name),
    rawText: text,
  };
}

function inferInventoryBrand(name = '') {
  const text = String(name || '').trim();
  const brands = [
    'The Ordinary', 'Life-Space', 'FROM LABS', 'I\'m VITA', 'A LAK', 'LABOH',
    'BEPLAIN', 'WHIPPED', 'ANUA', 'BOH', 'Bop', 'FIX X',
    '美迪惠尔', '果达', '素玳', '素黛', '欧莱雅', '潘婷', '独特艾琳', '小林', '养元青',
    '施颜适', '韩国正宫庄', '德玛贝尔', '阿比芙', '丽娜斯', '贝亲', '云南白药', '花王',
    '新肌源', '陶瑞丹', '可复美', '盛汇', '相宜本草'
  ];
  const normalized = text.replace(/\s+/g, ' ');
  const matched = brands.find(brand => normalized.toLowerCase().startsWith(brand.toLowerCase()));
  if (matched) return matched;
  const prefixMatch = normalized.match(/^([A-Za-z][A-Za-z\s-]{1,20}|[\u4e00-\u9fa5]{2,6})(?=面膜|洗发水|沐浴露|护手霜|精华|喷雾|凝胶|乳霜|护发素|漱口水|洁颜水|牙膏|维生素|益生菌|南瓜茶|冲剂|足包|软膜|洗面奶|补充液|棉片)/);
  return prefixMatch?.[1]?.trim() || '';
}

function normalizeInventoryText(rawText) {
  return String(rawText || '')
    .replace(/\\([*.])/g, '$1')
    .replace(/\\/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .trim();
}

function normalizeInventoryLine(rawText) {
  return normalizeInventoryText(rawText)
    .replace(/^\s*(?:[-*•]|\d{1,3}[.、)]|[①②③④⑤⑥⑦⑧⑨⑩]|\[[ xX]\])\s*/, '')
    .replace(/^#+\s*/, '')
    .trim();
}

function inferInventoryNameFromLine(text, quantityText) {
  const normalized = normalizeInventoryLine(text);
  const colonIndex = normalized.search(/[：:]/);
  const head = colonIndex > 0 ? normalized.slice(0, colonIndex) : normalized;
  const baseName = colonIndex > 0 ? head : cleanInventoryNameHead(head, quantityText);
  return baseName
    .replace(/(?:，|,)?\s*放(?:在|到)?[^，。；;\n]*?货架/g, '')
    .replace(/（.*?）|\(.*?\)/g, '')
    .replace(/备注.*/g, '')
    .trim();
}

function cleanInventoryNameHead(head = '', quantityText = '') {
  return String(head || '')
    .replace(/(?:，|,)?\s*放(?:在|到)?[^，。；;\n]*?货架/g, '')
    .replace(quantityText, '')
    .replace(/^(我|又|刚|已经|大概|大约|里面|还有|库存|记录|新增|增加|补充|了|买了|入手|收到)+/g, '')
    .replace(/(过期|到期|保质期|效期).*/g, '')
    .replace(/（.*?）|\(.*?\)/g, '')
    .replace(/备注.*/g, '')
    .replace(/(大概|大约|约)?[一二两三四五六七八九十\d]+(?:\.\d+)?\s*(小包|大盒|小罐|盒|片|包|瓶|支|袋|罐|个|件|张|套|组|板|粒|颗|枚|管|克|毫升|千克|抽|只|条|款|ml|ML|g|kg)/g, '')
    .replace(/[|｜]/g, ' ')
    .replace(/[:：,，。]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function inferShelfFromInventoryLine(line = '', name = '') {
  const shelfMatch = String(line || '').match(/放(?:在|到)?\s*([^，。；;\n]*?货架)/);
  if (shelfMatch?.[1]) return shelfMatch[1].trim();
  return inferInventoryShelf(name);
}

function isInventoryClearAllCommand(rawText, options = null) {
  const text = String(rawText || '').trim();
  if (!text) return false;
  if (options?.allowShortCommand && /^(?:删了|删除|删掉|清空|移除)(?:全部|所有)$/.test(text)) return true;
  const deleteWords = '(?:删了|删除|删掉|清空|移除|全部删除|全部删掉)';
  const inventoryTargets = '(?:所有|全部|全量|全部的|所有的)?(?:货架|物品|库存|库存物品)(?:和|及|以及|、)?(?:所有|全部|全量|全部的|所有的)?(?:货架|物品|库存|库存物品)?';
  return new RegExp(`^(?:把|将)?(?:我|我的|当前)?(?:的)?${inventoryTargets}.*${deleteWords}$`).test(text)
    || new RegExp(`^${deleteWords}.*(?:所有|全部|全量).*(?:货架|物品|库存)`).test(text);
}

function parseInventoryShelfDeleteCommand(rawText, options = null) {
  const text = String(rawText || '').trim();
  if (isInventoryClearAllCommand(text, options)) return { shelfName: null, scope: 'all' };
  const match = text.match(/(?:把|将)?\s*([^，。；;\n]*?货架)\s*(?:删了|删除|删掉|清空|移除)/)
    || text.match(/(?:删了|删除|删掉|清空|移除)\s*(?:掉|一下)?\s*([^，。；;\n]*?货架)/);
  if (!match) return null;
  const shelfName = match[1]
    .replace(/^(把|将|这个|那个|我的|当前|所有)/, '')
    .replace(/里的?$/, '')
    .trim();
  return shelfName ? { shelfName } : null;
}

function splitInventoryBulkLines(rawText) {
  const text = normalizeInventoryText(rawText).replace(/\s+(?=\d{1,3}[.、]\s*)/g, '\n');
  if (!text) return [];
  const hasListShape = /\n|[；;]/.test(text) || /(^|\n)\s*(?:[-*•]|\d+[.、)]|[①②③④⑤⑥⑦⑧⑨⑩])/.test(text);
  if (!hasListShape) return [text];
  return text
    .split(/\n+|[；;]/)
    .map(line => line.replace(/^\s*(?:[-*•]|\d+[.、)]|[①②③④⑤⑥⑦⑧⑨⑩]|\[[ xX]\])\s*/, '').trim())
    .map(line => line.replace(/^#+\s*/, '').trim())
    .filter(Boolean)
    .filter(line => !/^(以下|以上|合计|总计|清单|库存清单|最新|分类|类别|备注)[:：\s]/.test(line))
    .filter(line => !/^(以下|以上|合计|总计|清单|库存清单|最新)$/.test(line))
    .filter(line => !/^(第\d+项|标注|均记录|每.+规格|品牌待确认|规格未注明|每支规格未注明)/.test(line));
}

function isInvalidInventoryItemName(name) {
  const text = String(name || '').trim();
  if (!text) return true;
  if (isInventoryClearAllCommand(text, { allowShortCommand: true }) || parseInventoryShelfDeleteCommand(text)) return true;
  if (text.length > 40) return true;
  if (/^QA\d{3,}[A-Za-z0-9-]*$/i.test(text)) return true;
  if (/^[A-Z]{1,12}\d{2,}(?:-[A-Z0-9]+)*$/i.test(text) && !/[\u4e00-\u9fa5]/.test(text)) return true;
  if (/^(以下|以上|合计|总计|清单|库存清单|最新|告诉我|为什么|这是|这个|你|把那|那一|我刚|刚录入)/.test(text)) return true;
  if (/(库存产品|库存清单|一口气|没有做拆解|没有拆解|这是啥|告诉我|最新全|一大坨|雷霆)/.test(text)) return true;
  if (/[？?！!。；;]/.test(text)) return true;
  return false;
}

function parseInventoryEntries(rawText) {
  if (parseInventoryShelfDeleteCommand(rawText)) return [];
  const lines = splitInventoryBulkLines(rawText);
  const isBulk = lines.length > 1;
  const parsedEntries = lines
    .filter(line => !isBulk || shouldParseBulkInventoryLine(line))
    .map(line => parseInventoryEntry(line))
    .filter(Boolean)
    .filter(entry => !isInvalidInventoryItemName(entry.name));
  if (parsedEntries.length && lines.length > 1) return parsedEntries;
  if (parsedEntries.length > 1) return parsedEntries;
  const single = parseInventoryEntry(rawText);
  return single && !isInvalidInventoryItemName(single.name) ? [single] : [];
}

function shouldParseBulkInventoryLine(line) {
  const text = String(line || '').trim();
  if (!text) return false;
  if (findInventoryQuantity(text)) return true;
  return /(面膜|护手霜|补剂|维生素|药|食品|证件|耗材|手纸|卫生纸|抽纸|纸巾|纸|洗发水|沐浴露|牙膏|猫粮|狗粮)[:：]/.test(text);
}

function findInventoryQuantity(text) {
  const unitPattern = '(小包|大盒|小罐|盒|片|包|瓶|支|袋|罐|个|件|张|套|组|板|粒|颗|枚|管|克|毫升|千克|抽|只|条|款|ml|ML|g|kg)';
  const totalMatch = String(text || '').match(new RegExp(`共(?:约)?\\s*(\\d+(?:\\.\\d+)?|一|二|两|三|四|五|六|七|八|九|十)\\s*${unitPattern}`));
  if (totalMatch) {
    return { raw: totalMatch[0], quantity: normalizeChineseNumber(totalMatch[1]), unit: totalMatch[2] };
  }
  const matches = [...String(text || '').matchAll(new RegExp(`(\\d+(?:\\.\\d+)?|一|二|两|三|四|五|六|七|八|九|十)\\s*${unitPattern}`, 'g'))];
  if (!matches.length) return null;
  const ranked = matches.map(match => ({ raw: match[0], quantity: normalizeChineseNumber(match[1]), unit: match[2] }))
    .filter(item => Number.isFinite(item.quantity) && item.quantity > 0)
    .sort((a, b) => b.quantity - a.quantity);
  return ranked[0] || null;
}

function parseInventoryExpiryDate(text) {
  const raw = String(text || '');
  const isoMatch = raw.match(/(20\d{2})[-/.年](\d{1,2})(?:[-/.月](\d{1,2}))?/);
  if (isoMatch) {
    const year = isoMatch[1];
    const month = String(isoMatch[2]).padStart(2, '0');
    const day = String(isoMatch[3] || '01').padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  return null;
}

async function saveInventoryEntry(rawText) {
  const deterministicEntries = parseInventoryEntries(rawText);
  const inboxEventId = await createInventoryInboxEvent(rawText, { input_mode: 'text', source: 'inventory-page-text' });

  try {
    const result = await withTimeout(invokeParseInbox(inboxEventId), 18000, '云端 Agent 解析超时，已切换本地规则。');
    return summarizeParseInboxResult(result);
  } catch (agentError) {
    console.warn('cloud inventory agent failed, using local fallback', agentError);
    const processed = await getProcessedInboxEvent(inboxEventId);
    if (processed?.status === 'processed') return 'Agent 已完成库存解析。';

    const shelfDelete = parseInventoryShelfDeleteCommand(rawText, { allowShortCommand: true });
    if (shelfDelete) {
      const result = await deleteInventoryShelfLocally(shelfDelete.shelfName);
      await markInboxProcessedByShelfDeleteFallback(inboxEventId, shelfDelete.shelfName, result, agentError);
      if (shelfDelete.scope === 'all') return `云端 Agent 暂不可用，已按本地规则清空全部库存（${result.deletedCount}项）。`;
      return `云端 Agent 暂不可用，已按本地规则删除货架：${shelfDelete.shelfName}（${result.deletedCount}项）。`;
    }

    const parsedEntries = deterministicEntries.length ? deterministicEntries : parseInventoryEntries(rawText);
    if (!parsedEntries.length) {
      await markInboxNeedsReview(inboxEventId, agentError, { reason: 'local_parse_failed' });
      return '云端 Agent 暂不可用，且本地未识别出明确物品；已放入缓存记录待处理。';
    }

    const results = await saveInventoryEntriesLocally(parsedEntries, inboxEventId);
    await markInboxProcessedByFallback(inboxEventId, results, agentError);
    const preview = results.slice(0, 3).map(({ parsed }) => `${parsed.name} +${parsed.quantity}${parsed.unit}`).join('；');
    return `云端 Agent 暂不可用，已先按本地规则拆分并写入库存 ${results.length} 项：${preview}${results.length > 3 ? '...' : ''}`;
  }
}

async function saveInventoryEntriesLocally(parsedEntries, inboxEventId) {
  if (!parsedEntries.length) return [];
  const uniqueNames = [...new Set(parsedEntries.map(entry => entry.name).filter(Boolean))];
  const { data: existingItems, error: findError } = await supabase
    .from('items')
    .select('*')
    .eq('user_id', currentUser.id)
    .in('name', uniqueNames);
  if (findError) throw findError;

  const itemByName = new Map((existingItems || []).map(item => [item.name, item]));
  await updateExistingInventoryShelves(parsedEntries, itemByName);
  const missingEntries = uniqueNames
    .filter(name => !itemByName.has(name))
    .map(name => parsedEntries.find(entry => entry.name === name))
    .filter(Boolean);

  if (missingEntries.length) {
    const { data: createdItems, error: itemError } = await supabase
      .from('items')
      .insert(missingEntries.map(parsed => ({
        user_id: currentUser.id,
        name: parsed.name,
        brand: parsed.brand,
        category: parsed.category,
        shelf_name: parsed.shelfName,
        unit: parsed.unit,
        notes: `库存页批量录入：${parsed.rawText}`,
      })))
      .select('*');
    if (itemError) throw itemError;
    (createdItems || []).forEach(item => itemByName.set(item.name, item));
  }

  const batchRows = parsedEntries.map(parsed => ({
    user_id: currentUser.id,
    item_id: itemByName.get(parsed.name)?.id,
    quantity: parsed.quantity,
    status: 'normal',
    expiry_date: parsed.expiryDate,
    source_event_id: inboxEventId,
  })).filter(row => row.item_id);

  const { data: batches, error: batchError } = await supabase
    .from('inventory_batches')
    .insert(batchRows)
    .select('id, item_id');
  if (batchError) throw batchError;

  const batchByItemId = new Map((batches || []).map(batch => [batch.item_id, batch]));
  return parsedEntries.map(parsed => {
    const item = itemByName.get(parsed.name);
    const batch = item ? batchByItemId.get(item.id) : null;
    return { parsed, result: { item_id: item?.id, batch_id: batch?.id } };
  });
}

async function updateExistingInventoryShelves(parsedEntries, itemByName) {
  const updates = parsedEntries
    .map(parsed => ({ parsed, item: itemByName.get(parsed.name) }))
    .filter(({ parsed, item }) => item?.id && parsed.shelfName && item.shelf_name !== parsed.shelfName);
  for (const { parsed, item } of updates) {
    const { data, error } = await supabase
      .from('items')
      .update({ shelf_name: parsed.shelfName, category: parsed.category, brand: parsed.brand || item.brand, unit: parsed.unit || item.unit })
      .eq('user_id', currentUser.id)
      .eq('id', item.id)
      .select('*')
      .single();
    if (error) throw error;
    itemByName.set(parsed.name, data || { ...item, shelf_name: parsed.shelfName });
  }
}

async function deleteInventoryShelfLocally(shelfName) {
  let query = supabase
    .from('items')
    .select('id, name')
    .eq('user_id', currentUser.id);
  if (shelfName) query = query.eq('shelf_name', shelfName);
  const { data: items, error: findError } = await query;
  if (findError) throw findError;
  const ids = (items || []).map(item => item.id);
  if (!ids.length) return { deletedCount: 0, itemNames: [] };
  const { error: batchDeleteError } = await supabase
    .from('inventory_batches')
    .delete()
    .eq('user_id', currentUser.id)
    .in('item_id', ids);
  if (batchDeleteError) throw batchDeleteError;
  const { error: deleteError } = await supabase
    .from('items')
    .delete()
    .eq('user_id', currentUser.id)
    .in('id', ids);
  if (deleteError) throw deleteError;
  return { deletedCount: ids.length, itemNames: (items || []).map(item => item.name).filter(Boolean).slice(0, 5) };
}

async function markInboxProcessedByShelfDeleteFallback(inboxEventId, shelfName, result, agentError) {
  const isAll = !shelfName;
  await supabase.from('inbox_events').update({
    status: 'processed',
    processed_at: new Date().toISOString(),
    structured_json: {
      module: 'inventory',
      action: isAll ? 'clear_inventory' : 'delete_shelf',
      confidence: 0.9,
      inventory: isAll ? { scope: 'all' } : { shelf_name: shelfName },
      apply_result: {
        applied_records: [{
          module: 'inventory',
          table: 'items',
          title: isAll ? '清空全部库存' : `删除货架：${shelfName}`,
          name: shelfName,
          deleted_count: result.deletedCount,
        }],
        modules: ['inventory'],
      },
      fallback: true,
      fallback_reason: agentError?.message || String(agentError),
    },
  }).eq('id', inboxEventId).eq('user_id', currentUser.id);
}

async function getProcessedInboxEvent(inboxEventId) {
  const { data, error } = await supabase
    .from('inbox_events')
    .select('status, structured_json')
    .eq('id', inboxEventId)
    .eq('user_id', currentUser.id)
    .single();
  if (error) return null;
  return data;
}

async function saveInventoryEntryLocally(parsed, inboxEventId) {
  const { data: existingItems, error: findError } = await supabase
    .from('items')
    .select('*')
    .eq('user_id', currentUser.id)
    .eq('name', parsed.name)
    .limit(1);
  if (findError) throw findError;

  let item = existingItems?.[0];
  if (!item) {
    const { data: createdItem, error: itemError } = await supabase
      .from('items')
      .insert({
        user_id: currentUser.id,
        name: parsed.name,
        brand: parsed.brand,
        category: parsed.category,
        shelf_name: parsed.shelfName,
        unit: parsed.unit,
        notes: `库存页录入：${parsed.rawText}`,
      })
      .select('*')
      .single();
    if (itemError) throw itemError;
    item = createdItem;
  } else if (parsed.shelfName && item.shelf_name !== parsed.shelfName) {
    const { data: updatedItem, error: updateError } = await supabase
      .from('items')
      .update({ shelf_name: parsed.shelfName, category: parsed.category, brand: parsed.brand || item.brand, unit: parsed.unit || item.unit })
      .eq('user_id', currentUser.id)
      .eq('id', item.id)
      .select('*')
      .single();
    if (updateError) throw updateError;
    item = updatedItem || item;
  }

  const { data: batch, error: batchError } = await supabase
    .from('inventory_batches')
    .insert({
      user_id: currentUser.id,
      item_id: item.id,
      quantity: parsed.quantity,
      status: 'normal',
      expiry_date: parsed.expiryDate,
      source_event_id: inboxEventId,
    })
    .select('id')
    .single();
  if (batchError) throw batchError;
  return { item_id: item.id, batch_id: batch.id };
}

async function markInboxProcessedByFallback(inboxEventId, entries, agentError) {
  const normalizedEntries = Array.isArray(entries) ? entries : [entries];
  const appliedRecords = normalizedEntries.map(({ parsed, result }) => ({
    module: 'inventory',
    table: 'inventory_batches',
    item_id: result.item_id,
    batch_id: result.batch_id,
    title: `${parsed.name} +${parsed.quantity}${parsed.unit || ''}`,
  }));
  await supabase.from('inbox_events').update({
    status: 'processed',
    processed_at: new Date().toISOString(),
    structured_json: {
      module: 'inventory',
      action: 'increase',
      confidence: 0.7,
      intents: normalizedEntries.map(({ parsed }) => ({
        module: 'inventory',
        action: 'increase',
        inventory: {
          name: parsed.name,
          brand: parsed.brand,
          category: parsed.category,
          shelf_name: parsed.shelfName,
          quantity: parsed.quantity,
          unit: parsed.unit,
          expiry_date: parsed.expiryDate,
        },
      })),
      apply_result: { applied_records: appliedRecords, modules: ['inventory'] },
      fallback: true,
      fallback_reason: agentError?.message || String(agentError),
    },
  }).eq('id', inboxEventId).eq('user_id', currentUser.id);
}

async function markInboxNeedsReview(inboxEventId, agentError, extra = {}) {
  await supabase.from('inbox_events').update({
    status: 'needs_review',
    structured_json: {
      module: 'inventory',
      needs_review: true,
      error: agentError?.message || String(agentError),
      ...extra,
    },
  }).eq('id', inboxEventId).eq('user_id', currentUser.id);
}
async function cacheInventoryPending(rawText, message) {
  const { error } = await supabase.from('inbox_events').insert({
    user_id: currentUser.id,
    source: 'inventory-page',
    raw_text: rawText,
    module_guess: 'inventory',
    related_modules: ['inventory'],
    status: 'pending',
    structured_json: { cache_layer: true, reason: 'inventory_needs_agent' },
  });
  if (error) throw error;
  return message;
}

async function submitInventoryInput(input) {
  const rawText = input.value.trim();
  if (!rawText) return;
  const message = document.querySelector('[data-inventory-msg]');
  const parsedEntries = parseInventoryEntries(rawText);
  if (message) message.textContent = parsedEntries.length > 1 ? `识别到 ${parsedEntries.length} 项，批量写入中...` : '写入中...';
  try {
    const result = await saveInventoryEntry(rawText);
    input.value = '';
    if (message) message.textContent = result;
    await refreshAll();
    if (!$('modulePage')?.classList.contains('hidden') && $('modulePageTitle')?.textContent === '物品库存') {
      $('modulePageBody').innerHTML = renderInventoryModule(latestInventoryItems);
    }
  } catch (error) {
    if (message) message.textContent = error.message || '库存写入失败';
  }
}

function handleInventoryKeydown(event) {
  const input = event.target.closest?.('[data-inventory-input]');
  if (!input || event.key !== 'Enter' || event.shiftKey) return;
  event.preventDefault();
  submitInventoryInput(input);
}

function handleInventoryAction(event) {
  const submitButton = event.target.closest?.('[data-inventory-submit]');
  if (submitButton) {
    const input = document.querySelector('[data-inventory-input]');
    if (input) submitInventoryInput(input);
    return;
  }
  const voiceButton = event.target.closest?.('[data-inventory-voice]');
  if (voiceButton) {
    startInventoryVoiceInput();
  }
}

let inventorySpeechRecognition = null;
let inventorySpeechActive = false;
let learningSpeechRecognition = null;
let learningSpeechActive = false;

function getSpeechRecognitionCtor() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function startInventoryVoiceInput() {
  const message = document.querySelector('[data-inventory-msg]');
  const input = document.querySelector('[data-inventory-input]');
  const button = document.querySelector('[data-inventory-voice]');
  const SpeechRecognitionCtor = getSpeechRecognitionCtor();
  if (!SpeechRecognitionCtor) {
    if (message) message.textContent = '当前浏览器不支持语音识别；建议用 Chrome / Edge 打开。';
    return;
  }
  if (inventorySpeechActive && inventorySpeechRecognition) {
    inventorySpeechRecognition.stop();
    button?.classList.remove('is-listening');
    return;
  }

  const recognition = new SpeechRecognitionCtor();
  inventorySpeechRecognition = recognition;
  inventorySpeechActive = true;
  button?.classList.add('is-listening');
  recognition.lang = 'zh-CN';
  recognition.interimResults = true;
  recognition.continuous = false;
  if (message) message.textContent = '正在听你说库存变化...';

  let finalTranscript = '';
  recognition.onresult = (event) => {
    let interimTranscript = '';
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const transcript = event.results[index][0]?.transcript || '';
      if (event.results[index].isFinal) finalTranscript += transcript;
      else interimTranscript += transcript;
    }
    if (input) input.value = (finalTranscript || interimTranscript).trim();
  };
  recognition.onerror = (event) => {
    inventorySpeechActive = false;
    if (message) message.textContent = `语音识别失败：${event.error || '未知错误'}`;
  };
  recognition.onend = () => {
    inventorySpeechActive = false;
    button?.classList.remove('is-listening');
    const text = (finalTranscript || input?.value || '').trim();
    if (!text) {
      if (message) message.textContent = '没有识别到语音内容。';
      return;
    }
    if (message) message.textContent = `已识别：${text}，正在提交...`;
    if (input) submitInventoryInput(input);
  };
  recognition.start();
}
function safeStorageFileName(name) {
  const extension = String(name || '').split('.').pop() || 'upload';
  const base = String(name || 'inventory-photo').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 36) || 'inventory-photo';
  return `${base}.${extension.toLowerCase()}`;
}

async function uploadInventoryPhoto(file) {
  const path = `${currentUser.id}/inventory/${Date.now()}-${safeStorageFileName(file.name)}`;
  const { data, error } = await supabase.storage
    .from(INVENTORY_UPLOAD_BUCKET)
    .upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
  if (error) throw new Error(`图片上传失败：${error.message}。请确认 Supabase 已创建 ${INVENTORY_UPLOAD_BUCKET} bucket 和访问策略。`);
  return data.path;
}

async function processInventoryPhoto(file) {
  const storagePath = await uploadInventoryPhoto(file);
  const inboxEventId = await createInventoryInboxEvent(`请识别这张库存图片，并提取物品名称、品牌、数量、单位、位置、过期时间：${file.name}`, {
    source: 'inventory-page-photo',
    input_mode: 'photo',
    attachment: {
      bucket: INVENTORY_UPLOAD_BUCKET,
      path: storagePath,
      file_name: file.name,
      mime_type: file.type || 'application/octet-stream',
      size: file.size,
    },
  });
  try {
    const result = await invokeParseInbox(inboxEventId);
    return summarizeParseInboxResult(result);
  } catch (error) {
    await markInboxNeedsReview(inboxEventId, error, { reason: 'photo_parse_failed', attachment_path: storagePath });
    return `图片已上传，但视觉解析暂未完成：${file.name}。已进入缓存记录待处理。`;
  }
}
async function handleInventoryPhoto(event) {
  const input = event.target.closest?.('[data-inventory-photo]');
  if (!input || !input.files?.length) return;
  const files = [...input.files];
  const message = document.querySelector('[data-inventory-msg]');
  if (message) message.textContent = `正在上传并识别 ${files.length} 个文件...`;
  try {
    const results = [];
    for (const file of files) {
      results.push(await processInventoryPhoto(file));
    }
    if (message) message.textContent = results.join('；');
    input.value = '';
    await refreshAll();
    if (!$('modulePage')?.classList.contains('hidden') && $('modulePageTitle')?.textContent === '物品库存') {
      $('modulePageBody').innerHTML = renderInventoryModule(latestInventoryItems);
    }
  } catch (error) {
    if (message) message.textContent = error.message || '照片上传/识别失败';
  }
}
async function loadHealthMetrics() {
  const { data, error } = await supabase
    .from('health_metrics')
    .select('*')
    .eq('user_id', currentUser.id)
    .order('measured_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) console.warn(error);
  latestHealthMetrics = data || [];
}

async function loadHealthLogs() {
  const { data, error } = await supabase
    .from('health_logs')
    .select('*')
    .eq('user_id', currentUser.id)
    .order('logged_at', { ascending: false })
    .limit(80);
  if (error) console.warn(error);
  const rows = (data || []).filter(row => !isHealthReviewLog(row));
  const pollutedRows = rows.filter(isInventoryPollutionHealthLog);
  latestHealthLogs = rows.filter(row => !isInventoryPollutionHealthLog(row));
  if (pollutedRows.length) cleanupInventoryPollutionHealthLogs(pollutedRows);
}

function isInventoryPollutionHealthLog(row) {
  const text = `${row?.log_type || ''} ${row?.summary || ''} ${row?.structured_json?.raw_text || ''}`;
  return /最新全量库存清单|未开封库存产品|库存页批量录入|库存清单，共\d+项|均记录为.*库存产品/.test(text);
}

async function cleanupInventoryPollutionHealthLogs(rows) {
  const ids = rows.map(row => row.id).filter(Boolean);
  if (!ids.length || !currentUser) return;
  try {
    const { error } = await supabase
      .from('health_logs')
      .delete()
      .eq('user_id', currentUser.id)
      .in('id', ids);
    if (error) console.warn('cleanup inventory pollution health logs failed', error);
  } catch (error) {
    console.warn('cleanup inventory pollution health logs failed', error);
  }
}

async function loadLifeSops() {
  const { data, error } = await supabase
    .from('life_sops')
    .select('*')
    .eq('user_id', currentUser.id)
    .order('created_at', { ascending: false })
    .limit(30);
  if (error) console.warn(error);
  latestLifeSops = data || [];
}

async function loadFinanceRecords() {
  const { data, error } = await supabase
    .from('finance_records')
    .select('*')
    .eq('user_id', currentUser.id)
    .order('created_at', { ascending: false })
    .limit(30);
  if (error) console.warn(error);
  latestFinanceRecords = data || [];
}

async function loadLearningRecords() {
  const [readingResult, cardsResult] = await Promise.all([
    supabase.from('reading_records').select('*').eq('user_id', currentUser.id).order('created_at', { ascending: false }).limit(80),
    supabase.from('knowledge_cards').select('*').eq('user_id', currentUser.id).order('created_at', { ascending: false }).limit(160),
  ]);
  if (readingResult.error) console.warn(readingResult.error);
  if (cardsResult.error) console.warn(cardsResult.error);
  latestReadingRecords = readingResult.data || [];
  latestKnowledgeCards = cardsResult.data || [];
}

async function loadRelationships() {
  const { data, error } = await supabase
    .from('relationships')
    .select('*')
    .eq('user_id', currentUser.id)
    .order('created_at', { ascending: false })
    .limit(30);
  if (error) console.warn(error);
  latestRelationships = data || [];
}

async function loadDecisions() {
  const { data, error } = await supabase
    .from('decisions')
    .select('*')
    .eq('user_id', currentUser.id)
    .order('created_at', { ascending: false })
    .limit(30);
  if (error) console.warn(error);
  latestDecisions = data || [];
}

async function loadReviews() {
  const { data, error } = await supabase
    .from('reviews')
    .select('*')
    .eq('user_id', currentUser.id)
    .order('created_at', { ascending: false })
    .limit(30);
  if (error) console.warn(error);
  latestReviews = data || [];
}

function renderHealthLogRow(row) {
  return renderGenericModuleRow(row.summary, humanizeEnumText(row.log_type || '健康记录'), new Date(row.logged_at || row.created_at).toLocaleString());
}

function renderLifeSopRow(row) {
  return renderGenericModuleRow(row.title || row.sop_name || row.scenario, row.next_action || humanizeEnumText(row.status) || row.notes, humanizeEnumText(row.scenario || 'life_sop'));
}

function renderFinanceRow(row) {
  return renderGenericModuleRow(row.title || humanizeEnumText(row.record_type), row.notes || humanizeEnumText(row.category) || row.occurred_on, row.amount ? `¥${row.amount}` : '财务记录');
}

function renderLearningRow(row) {
  if (row._kind === 'reading') return renderGenericModuleRow(row.book_title || row.title, row.notes || row.progress || humanizeEnumText(row.status), '阅读记录');
  return renderGenericModuleRow(row.title, row.content || row.summary || humanizeEnumText(row.card_type), humanizeEnumText(row.source || '知识卡片'));
}

function renderRelationshipRow(row) {
  return renderGenericModuleRow(row.name, row.notes || humanizeEnumText(row.relation_type) || row.next_action, row.important_date || '关系记录');
}

function renderDecisionRow(row) {
  return renderGenericModuleRow(row.title, row.reason || row.background || row.result_review, row.decision_date || '决策记录');
}

function renderReviewRow(row) {
  return renderGenericModuleRow(humanizeEnumText(row.period || row.module_key || '复盘记录'), row.actual || row.gap || row.next_adjustment || '复盘摘要', row.score ? `评分：${row.score}/10` : '复盘记录');
}

function humanizeEnumText(value) {
  const text = String(value || '').trim();
  const map = {
    active: '启用中', inactive: '已停用', pending: '待处理', needs_review: '待复核', processed: '已处理', failed: '处理失败',
    life_sop: '生活流程', finance: '财务记录', relationship: '关系记录', decision: '决策记录', review: '复盘记录',
    task_completion: '任务完成复盘', manual: '手动记录', exercise: '运动记录', sleep: '睡眠记录', medication: '用药/补剂记录',
    tasks: '个人任务', inventory: '物品库存', health: '健康管理', learning: '学习记录', inbox_agent: 'Agent 记录',
  };
  if (map[text]) return map[text];
  return text.replace(/_/g, ' ');
}

function renderGenericModuleRow(title, summary, meta) {
  const safeTitle = humanizeEnumText(title || '未命名记录');
  const safeSummary = humanizeEnumText(summary || '');
  const safeMeta = humanizeEnumText(meta || '');
  return `
    <div class="row">
      <div class="row-title">${escapeHtml(safeTitle)}</div>
      <div class="row-meta">${escapeHtml(safeSummary)}</div>
      <div class="row-meta">${escapeHtml(safeMeta)}</div>
    </div>
  `;
}

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}
let draggedInventoryItem = null;
let inventoryToastTimer = null;

function showInventoryToast(message) {
  const node = document.querySelector('[data-inventory-msg]');
  if (!node) return;
  node.textContent = message;
  node.classList.add('is-visible');
  clearTimeout(inventoryToastTimer);
  inventoryToastTimer = setTimeout(() => node.classList.remove('is-visible'), 2400);
}

function handleInventoryShelfWheel(event) {
  const board = event.target.closest?.('.inventory-shelf-case .shelf-board');
  if (!board || board.scrollWidth <= board.clientWidth) return;
  const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
  board.scrollLeft += delta;
  event.preventDefault();
}

function handleInventoryDragStart(event) {
  const item = event.target.closest?.('.inventory-shelf-case .shelf-item');
  if (!item) return;
  if (item.dataset.inventoryMergedCount) {
    event.preventDefault();
    showInventoryToast('已合并展示的相同产品暂不支持拖拽，请先在数据层合并后再移动。');
    return;
  }
  draggedInventoryItem = item;
  item.classList.add('is-dragging');
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', item.dataset.inventoryItemId || 'inventory-item');
}

function handleInventoryDragOver(event) {
  if (!draggedInventoryItem) return;
  const board = event.target.closest?.('.inventory-shelf-case .shelf-board');
  if (!board) return;
  event.preventDefault();
  board.classList.add('is-over');
}

function handleInventoryDrop(event) {
  if (!draggedInventoryItem) return;
  const board = event.target.closest?.('.inventory-shelf-case .shelf-board');
  if (!board) return;
  event.preventDefault();
  const targetItem = event.target.closest?.('.shelf-item');
  if (targetItem && targetItem !== draggedInventoryItem && board.contains(targetItem)) board.insertBefore(draggedInventoryItem, targetItem);
  else board.appendChild(draggedInventoryItem);
  board.classList.remove('is-over');
  const shelfName = board.closest('.shelf-unit')?.querySelector('.shelf-title h3')?.textContent?.trim() || '目标货架';
  showInventoryToast(`已移动到${shelfName}`);
}

function handleInventoryDragEnd() {
  draggedInventoryItem?.classList.remove('is-dragging');
  document.querySelectorAll('.inventory-shelf-case .shelf-board').forEach(board => board.classList.remove('is-over'));
  draggedInventoryItem = null;
}
function rerenderLearningModule(view = 'home', options = {}) {
  if ($('modulePage')?.classList.contains('hidden')) return;
  if ($('modulePageTitle')?.textContent !== '学习系统') return;
  $('modulePageBody').innerHTML = renderLearningModule(view, options);
}

function setLearningMessage(message) {
  const node = document.querySelector('.learning-system [data-learning-msg]');
  if (node) node.textContent = message || '';
}

async function saveLearningQuickInput() {
  const input = document.querySelector('.learning-system [data-learning-quick-input]');
  const rawText = input?.value.trim();
  if (!rawText) return;
  setLearningMessage('记录中...');
  const isReading = /阅读|读完|读了|《.+》|书|章节|chapter/i.test(rawText);
  let inboxEventId = null;
  try {
    const { data: eventData, error: eventError } = await supabase.from('inbox_events').insert({
      user_id: currentUser.id,
      source: 'learning_quick_input',
      raw_text: rawText,
      module_guess: 'learning',
      related_modules: ['learning'],
      status: 'pending',
      structured_json: { cache_layer: true, target_module: 'learning', internal_flow: 'learning_mvp_quick_input' },
    }).select('id').single();
    if (eventError) throw eventError;
    inboxEventId = eventData?.id || null;
    if (isReading) {
      const titleMatch = rawText.match(/《([^》]+)》/);
      const bookTitle = titleMatch?.[1] || rawText.slice(0, 28);
      const { error } = await supabase.from('reading_records').insert({ user_id: currentUser.id, source: 'learning_quick_input', book_title: bookTitle, progress: rawText, note: rawText, read_at: new Date().toISOString() });
      if (error) throw error;
      if (inboxEventId) await supabase.from('inbox_events').update({ status: 'processed', processed_at: new Date().toISOString(), structured_json: { cache_layer: true, target_module: 'learning', internal_flow: 'learning_mvp_quick_input', apply_result: { applied_records: [{ table: 'reading_records', module: 'learning', action: 'insert' }] } } }).eq('id', inboxEventId);
    } else {
      const { error } = await supabase.from('knowledge_cards').insert({ user_id: currentUser.id, title: rawText.slice(0, 32), card_type: 'learning_progress', content: rawText, tags: inferLearningAssetLabels({ title: rawText, content: rawText }).slice(0, 3), source: 'learning_quick_input' });
      if (error) throw error;
      if (inboxEventId) await supabase.from('inbox_events').update({ status: 'processed', processed_at: new Date().toISOString(), structured_json: { cache_layer: true, target_module: 'learning', internal_flow: 'learning_mvp_quick_input', apply_result: { applied_records: [{ table: 'knowledge_cards', module: 'learning', card_type: 'learning_progress', action: 'insert' }] } } }).eq('id', inboxEventId);
    }
    if (input) input.value = '';
    await loadLearningRecords();
    rerenderLearningModule('home');
    setLearningMessage('已记录到学习系统。');
  } catch (error) {
    console.warn('save learning quick failed', error);
    if (inboxEventId) await supabase.from('inbox_events').update({ status: 'failed', processed_at: new Date().toISOString(), structured_json: { cache_layer: true, target_module: 'learning', internal_flow: 'learning_mvp_quick_input', error: error.message || '学习记录保存失败' } }).eq('id', inboxEventId);
    setLearningMessage(error.message || '学习记录保存失败');
  }
}

async function saveLearningDiary() {
  const titleInput = document.querySelector('.learning-system [data-learning-diary-title]');
  const bodyInput = document.querySelector('.learning-system [data-learning-diary-body]');
  const title = titleInput?.value.trim() || `学习日记 ${todayString()}`;
  const plainText = (bodyInput?.innerText || bodyInput?.value || '').trim();
  const content = sanitizeLearningDiaryHtml(bodyInput?.innerHTML || bodyInput?.value || plainText);
  if (!plainText) return setLearningMessage('请先写一点日记内容。');
  setLearningMessage('保存中...');
  try {
    const { error } = await supabase.from('knowledge_cards').insert({ user_id: currentUser.id, title, card_type: 'learning_diary', content, tags: ['私密日记', '学习复盘'], source: 'learning_diary' });
    if (error) throw error;
    await loadLearningRecords();
    rerenderLearningModule('diary');
  } catch (error) {
    console.warn('save learning diary failed', error);
    setLearningMessage(error.message || '日记保存失败');
  }
}

function showLearningFolderComposer() {
  const composer = document.querySelector('.learning-system [data-learning-folder-composer]');
  const input = composer?.querySelector('[data-learning-folder-name]');
  if (!composer || !input) return setLearningMessage('当前页面暂不能新建文件夹。');
  composer.classList.remove('hidden');
  input.value = '';
  input.focus();
  setLearningMessage('输入文件夹名称后按 Enter 保存。');
}

function hideLearningFolderComposer() {
  const composer = document.querySelector('.learning-system [data-learning-folder-composer]');
  const input = composer?.querySelector('[data-learning-folder-name]');
  if (input) input.value = '';
  composer?.classList.add('hidden');
}

async function createLearningFolder() {
  const composer = document.querySelector('.learning-system [data-learning-folder-composer]');
  const input = composer?.querySelector('[data-learning-folder-name]');
  const folderName = input?.value?.trim() || '';
  if (!folderName) {
    hideLearningFolderComposer();
    return setLearningMessage('已取消新建文件夹。');
  }
  const parentKey = composer?.dataset.learningGroup || '';
  const parentGroup = parentKey ? buildLearningAssetGroups(latestKnowledgeCards).find(group => group.key === parentKey) : null;
  const parentLabel = parentGroup?.label || (parentKey ? getLearningGroupLabelByKey(parentKey) : '');
  const parentPath = parentGroup?.pathLabels || (parentLabel ? [parentLabel] : []);
  const folderKey = parentKey ? `${parentKey}--${normalizeLearningGroupKey(folderName)}` : normalizeLearningGroupKey(folderName);
  const pathLabels = parentKey ? [...parentPath, folderName] : [folderName];
  try {
    setLearningMessage('正在新建文件夹...');
    const meta = { type: '文件夹', folder: folderName, folder_key: folderKey, parent_key: parentKey, parent_label: parentLabel, path_labels: pathLabels };
    const tags = parentKey ? [parentLabel, folderName].filter(Boolean) : [folderName];
    const { error } = await supabase.from('knowledge_cards').insert({ user_id: currentUser.id, title: folderName, card_type: 'learning_asset_folder', content: JSON.stringify(meta), tags, source: 'learning_asset' });
    if (error) throw error;
    hideLearningFolderComposer();
    await loadLearningRecords();
    rerenderLearningModule(parentKey ? 'folder' : 'assets', { group: parentKey });
    setLearningMessage(parentKey ? `已在当前目录新建文件夹：${folderName}` : `已新建文件夹：${folderName}`);
  } catch (error) {
    console.warn('create learning folder failed', error);
    setLearningMessage(error.message || '新建失败');
  }
}

async function readLearningTextFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || '').slice(0, 20000));
    reader.onerror = () => reject(reader.error || new Error('读取文本文件失败'));
    reader.readAsText(file, 'utf-8');
  });
}

function isInlineLearningTextAsset(file) {
  return /\.txt$/i.test(file?.name || '') || /^text\/plain/i.test(file?.type || '');
}

function isAllowedLearningStorageFile(file) {
  const name = file?.name || '';
  const mime = file?.type || '';
  const extension = String(name).split('.').pop()?.toLowerCase() || '';
  return LEARNING_STORAGE_EXTENSIONS.includes(extension) || LEARNING_STORAGE_MIME_TYPES.includes(mime);
}

function formatLearningUploadError(error, fileName = '') {
  const message = String(error?.message || error || '');
  if (/mime type .* is not supported/i.test(message)) return `线上存储暂未开通该文件类型：${fileName || '该文件'}。请先换成 PDF、图片或 TXT，或联系开发同步 Storage 白名单。`;
  if (/not supported|unsupported/i.test(message)) return `当前文件类型暂不支持：${fileName || '该文件'}。支持 PDF、Office、CSV、图片和 TXT。`;
  return message || '上传失败，请稍后重试。';
}

async function uploadLearningAssets(input) {
  const files = [...(input.files || [])];
  if (!files.length) return;
  const groupKey = input.dataset.learningGroup || document.querySelector('.learning-system')?.dataset.learningGroup || '';
  const group = groupKey ? buildLearningAssetGroups(latestKnowledgeCards).find(item => item.key === groupKey) : null;
  const groupLabel = group?.label || getLearningGroupLabelByKey(groupKey);
  const groupPathLabels = group?.pathLabels || (groupLabel ? [groupLabel] : []);
  setLearningMessage(`正在上传 ${files.length} 个资产...`);
  try {
    for (const file of files) {
      let meta;
      let contentForLabels = `${groupLabel} ${file.type || ''}`;
      if (isInlineLearningTextAsset(file)) {
        const inlineText = await readLearningTextFile(file);
        const path = `${currentUser.id}/learning-assets/${Date.now()}-${safeStorageFileName(file.name)}`;
        const { data, error } = await supabase.storage.from(INVENTORY_UPLOAD_BUCKET).upload(path, file, { contentType: file.type || 'text/plain', upsert: false });
        if (error) throw new Error(formatLearningUploadError(error, file.name));
        meta = { type: '文本文件', size: formatFileSize(file.size), bucket: INVENTORY_UPLOAD_BUCKET, path: data.path, file_name: file.name, inline_text: inlineText };
        contentForLabels = `${contentForLabels} ${inlineText.slice(0, 300)}`;
      } else {
        if (!isAllowedLearningStorageFile(file)) throw new Error(`当前文件类型暂不支持：${file.name}。支持 PDF、Office、CSV、图片和 TXT。`);
        const path = `${currentUser.id}/learning-assets/${Date.now()}-${safeStorageFileName(file.name)}`;
        const { data, error } = await supabase.storage.from(INVENTORY_UPLOAD_BUCKET).upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
        if (error) throw new Error(formatLearningUploadError(error, file.name));
        meta = { type: inferLearningFileType(file.name, file.type), size: formatFileSize(file.size), bucket: INVENTORY_UPLOAD_BUCKET, path: data.path, file_name: file.name };
      }
      if (groupKey) {
        meta.group_key = groupKey;
        meta.group_label = groupLabel;
        meta.path_labels = groupPathLabels;
      }
      const tags = inferLearningAssetLabels({ title: file.name, content: contentForLabels, tags: groupLabel ? [groupLabel] : [] }).slice(0, 4);
      const { error: cardError } = await supabase.from('knowledge_cards').insert({ user_id: currentUser.id, title: file.name, card_type: 'learning_asset', content: JSON.stringify(meta), tags, source: 'learning_asset' });
      if (cardError) throw cardError;
    }
    input.value = '';
    await loadLearningRecords();
    rerenderLearningModule(groupKey ? 'folder' : 'assets', { group: groupKey });
    setLearningMessage(`已添加 ${files.length} 个学习资产。`);
  } catch (error) {
    console.warn('upload learning asset failed', error);
    setLearningMessage(formatLearningUploadError(error));
  }
}

async function downloadLearningAsset(assetId) {
  const asset = latestKnowledgeCards.find(card => card.id === assetId);
  const meta = asset ? parseLearningAssetMeta(asset) : null;
  if (!meta?.path || !meta?.bucket) return setLearningMessage('这个资产还没有可下载文件，只保存了文本记录。');
  try {
    setLearningMessage('正在准备下载...');
    const { data, error } = await supabase.storage.from(meta.bucket).createSignedUrl(meta.path, 120);
    if (error) throw error;
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
    setLearningMessage('已打开下载链接。');
  } catch (error) {
    console.warn('download learning asset failed', error);
    setLearningMessage(error.message || '下载失败');
  }
}

async function downloadCurrentLearningAssets() {
  const system = document.querySelector('.learning-system');
  const view = system?.dataset.learningView || 'assets';
  const groupKey = system?.dataset.learningGroup || '';
  const groups = buildLearningAssetGroups(latestKnowledgeCards);
  const group = groups.find(item => item.key === groupKey);
  const sourceItems = view === 'folder' && group ? group.items : getLearningAssetCards(latestKnowledgeCards);
  const downloadable = sourceItems.map(item => ({ item, meta: parseLearningAssetMeta(item) })).filter(({ meta }) => meta?.path && meta?.bucket);
  if (!downloadable.length) return setLearningMessage('当前目录没有可下载文件。');
  setLearningMessage(`准备下载 ${downloadable.length} 个文件...`);
  for (const { meta } of downloadable.slice(0, 6)) {
    const { data, error } = await supabase.storage.from(meta.bucket).createSignedUrl(meta.path, 120);
    if (error) throw error;
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  }
  if (downloadable.length > 6) setLearningMessage('已打开前 6 个文件；批量打包下载后续接入。');
  else setLearningMessage(`已打开 ${downloadable.length} 个下载链接。`);
}

function inferLearningFileType(name = '', mime = '') {
  const text = `${name} ${mime}`.toLowerCase();
  if (/\.(png|jpe?g|webp|heic|heif)|image\//.test(text)) return '图片';
  if (/\.docx?|word/.test(text)) return 'Word 文档';
  if (/\.pptx?|powerpoint|presentation/.test(text)) return 'PPT 文档';
  if (/\.xlsx?|excel|spreadsheet|csv/.test(text)) return '表格文件';
  if (/\.txt|text\/plain/.test(text)) return '文本文件';
  if (/\.pdf|pdf/.test(text)) return 'PDF 文档';
  if (/url|link|https?:/.test(text)) return '链接';
  return '文件';
}

function formatFileSize(size = 0) {
  const value = Number(size || 0);
  if (!value) return '';
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

function handleLearningAction(event) {
  const trigger = event.target.closest?.('[data-learning-action]');
  const formatButton = event.target.closest?.('[data-learning-format]');
  if (formatButton) {
    event.preventDefault();
    return applyLearningDiaryFormat(formatButton.dataset.learningFormat);
  }
  if (!trigger) return;
  event.preventDefault();
  const action = trigger.dataset.learningAction;
  if (action === 'view') return rerenderLearningModule(trigger.dataset.learningViewTarget || 'home', { group: trigger.dataset.learningGroup });
  if (action === 'view-diary') return rerenderLearningModule('diaryDetail', { diaryId: trigger.dataset.learningDiaryId });
  if (action === 'quick-save') return saveLearningQuickInput();
  if (action === 'voice-quick') return startLearningVoiceInput();
  if (action === 'focus-asset') return focusLearningHomeAsset(trigger);
  if (action === 'save-diary') return saveLearningDiary();
  if (action === 'new-folder') return showLearningFolderComposer();
  if (action === 'create-folder-inline') return createLearningFolder();
  if (action === 'cancel-folder-inline') return hideLearningFolderComposer();
  if (action === 'download-asset') return downloadLearningAsset(trigger.dataset.learningAssetId);
  if (action === 'download-current') return downloadCurrentLearningAssets();
  if (action === 'refresh-review') return rerenderLearningModule('home');
}

function applyLearningDiaryFormat(format) {
  const editor = document.querySelector('.learning-system [data-learning-diary-body]');
  editor?.focus();
  const commands = {
    bold: ['bold'],
    h2: ['formatBlock', 'h2'],
    list: ['insertUnorderedList'],
    check: ['insertHTML', '<ul><li>☑ </li></ul>'],
    quote: ['formatBlock', 'blockquote'],
    line: ['insertHorizontalRule'],
  };
  const command = commands[format];
  if (!command) return;
  document.execCommand?.(command[0], false, command[1]);
}

function handleLearningKeydown(event) {
  const quickInput = event.target.closest?.('[data-learning-quick-input]');
  if (quickInput && event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    saveLearningQuickInput();
  }
  const folderInput = event.target.closest?.('[data-learning-folder-name]');
  if (folderInput && event.key === 'Enter') {
    event.preventDefault();
    createLearningFolder();
  }
  if (folderInput && event.key === 'Escape') {
    event.preventDefault();
    hideLearningFolderComposer();
  }
}

function startLearningVoiceInput() {
  const message = document.querySelector('.learning-system [data-learning-msg]');
  const input = document.querySelector('.learning-system [data-learning-quick-input]');
  const button = document.querySelector('.learning-system [data-learning-action="voice-quick"]');
  const SpeechRecognitionCtor = getSpeechRecognitionCtor();
  if (!SpeechRecognitionCtor) {
    if (message) message.textContent = '当前浏览器不支持语音识别；建议用 Chrome / Edge 打开。';
    input?.focus();
    return;
  }
  if (learningSpeechActive && learningSpeechRecognition) {
    learningSpeechRecognition.stop();
    button?.classList.remove('is-listening');
    return;
  }

  const recognition = new SpeechRecognitionCtor();
  learningSpeechRecognition = recognition;
  learningSpeechActive = true;
  button?.classList.add('is-listening');
  recognition.lang = 'zh-CN';
  recognition.interimResults = true;
  recognition.continuous = false;
  if (message) message.textContent = '正在听你说学习记录...';

  let finalTranscript = '';
  recognition.onresult = (event) => {
    let interimTranscript = '';
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      const transcript = event.results[index][0]?.transcript || '';
      if (event.results[index].isFinal) finalTranscript += transcript;
      else interimTranscript += transcript;
    }
    if (input) input.value = (finalTranscript || interimTranscript).trim();
  };
  recognition.onerror = (event) => {
    learningSpeechActive = false;
    button?.classList.remove('is-listening');
    if (message) message.textContent = `语音识别失败：${event.error || '未知错误'}`;
  };
  recognition.onend = () => {
    learningSpeechActive = false;
    button?.classList.remove('is-listening');
    const text = (finalTranscript || input?.value || '').trim();
    if (!text) {
      if (message) message.textContent = '没有识别到语音内容。';
      input?.focus();
      return;
    }
    if (message) message.textContent = `已识别：${text}`;
    input?.focus();
  };
  recognition.start();
}

function handleLearningUpload(event) {
  const input = event.target.closest?.('[data-learning-upload]');
  if (!input) return;
  uploadLearningAssets(input);
}
function handleGlobalNavigationClick(event) {
  const pageLink = event.target.closest?.('[data-page]');
  if (pageLink) {
    event.preventDefault();
    showPage(pageLink.dataset.page);
    return;
  }

  const backButton = event.target.closest?.('#moduleBackBtn, [data-back-home]');
  if (backButton) {
    event.preventDefault();
    showPage('homePage');
    return;
  }

  const moduleCard = event.target.closest?.('[data-module-key]');
  if (moduleCard && moduleCard.classList.contains('module-card')) {
    event.preventDefault();
    openModulePage(moduleCard.dataset.moduleKey);
  }
}

function bindStaticControls() {
  $('loginBtn')?.addEventListener('click', login);
  $('signupBtn')?.addEventListener('click', signUp);
  $('logoutBtn')?.addEventListener('click', logout);
  $('quickSaveBtn')?.addEventListener('click', saveQuick);
  $('clearProcessedBtn')?.addEventListener('click', clearProcessedCache);
  $('passwordInput')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') login();
  });
  $('emailInput')?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') $('passwordInput')?.focus();
  });
}

async function bootApp() {
  try {
    const { data } = await supabase.auth.getSession();
    await handleSession(data.session, { resetPage: true, forceRefresh: true });
  } catch (error) {
    console.error('app boot failed', error);
    currentUser = null;
    sessionBootstrapped = false;
    showAuthed(false);
    setMsg('authMsg', `初始化失败：${error.message || error}`);
  }
}

bindStaticControls();
document.addEventListener('click', handleGlobalNavigationClick);
document.addEventListener('pointerup', handleTaskDeckPointer);
document.addEventListener('keydown', handleTaskDeckKeydown);
document.addEventListener('keydown', handleTaskCreateKeydown);
document.addEventListener('keydown', handleHealthAddKeydown);
document.addEventListener('keydown', handleInventoryKeydown);
document.addEventListener('keydown', handleLearningKeydown);
document.addEventListener('change', handleTaskToggle);
document.addEventListener('change', handleHealthUpload);
document.addEventListener('change', handleInventoryPhoto);
document.addEventListener('change', handleLearningUpload);
document.addEventListener('click', handleTaskCheckClick, true);
document.addEventListener('click', handleTaskAction);
document.addEventListener('click', handleTaskPageFilter);
document.addEventListener('input', handleDoneSearchInput);
document.addEventListener('click', handleCacheAction);
document.addEventListener('click', handleHealthAction);
document.addEventListener('click', handleInventoryAction);
document.addEventListener('click', handleLearningAction);
document.addEventListener('wheel', handleInventoryShelfWheel, { passive: false });
document.addEventListener('dragstart', handleInventoryDragStart);
document.addEventListener('dragover', handleInventoryDragOver);
document.addEventListener('drop', handleInventoryDrop);
document.addEventListener('dragend', handleInventoryDragEnd);
document.addEventListener('dragstart', handleTaskDragStart);
document.addEventListener('dragover', handleTaskDragOver);
document.addEventListener('drop', handleTaskDrop);
document.addEventListener('dragend', handleTaskDragEnd);
window.addEventListener('hashchange', handleCacheHashAction);

bootApp();
handleCacheHashAction();

supabase.auth.onAuthStateChange((event, session) => {
  if (session?.user && !localStorage.getItem(LOGIN_TIME_KEY)) markLoginFresh();
  if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
    currentUser = session?.user || currentUser;
    return;
  }
  const isNewSignIn = event === 'SIGNED_IN' && currentUser?.id !== session?.user?.id;
  handleSession(session, { resetPage: isNewSignIn, forceRefresh: isNewSignIn }).catch((error) => {
    console.error('auth state handling failed', error);
    setMsg('authMsg', `登录状态同步失败：${error.message || error}`);
  });
});













































