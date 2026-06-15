// ============================================================
// TaskFlow v2 — Tags + Due Date Reminders
// ============================================================
const LS_KEY = 'taskflow_v2_tasks';
const SNOOZE_KEY = 'taskflow_snooze';

const PRESET_TAGS = ['work','study','personal','urgent','health'];
const TAG_COLORS = { work:'tag-work', study:'tag-study', personal:'tag-personal', urgent:'tag-urgent', health:'tag-health' };

let state = {
  tasks: [], filter: 'all', editingId: null,
  undoStack: [], pendingTags: [], editPendingTags: [],
  activeTagFilter: null, searchQuery: '', snoozed: {},
  currentReminderTaskId: null
};

// ── LocalStorage ──────────────────────────────────────────
function lsSave(t) { try { localStorage.setItem(LS_KEY, JSON.stringify(t)); } catch {} }
function lsLoad()  { try { return JSON.parse(localStorage.getItem(LS_KEY)) || []; } catch { return []; } }
function snoozeLoad() { try { return JSON.parse(localStorage.getItem(SNOOZE_KEY)) || {}; } catch { return {}; } }
function snoozeSave() { try { localStorage.setItem(SNOOZE_KEY, JSON.stringify(state.snoozed)); } catch {} }

// ── API ───────────────────────────────────────────────────
async function apiFetch(url, opts={}, retries=3) {
  try {
    const res = await fetch(url, { headers:{'Content-Type':'application/json'}, ...opts });
    if (!res.ok) throw new Error('HTTP '+res.status);
    setOnline(true); return await res.json();
  } catch(e) {
    if (retries>0) { await new Promise(r=>setTimeout(r,2000)); return apiFetch(url,opts,retries-1); }
    setOnline(false); throw e;
  }
}

function setOnline(on) {
  const b = document.getElementById('syncBadge');
  b.textContent = on ? '● Live' : '◌ Offline';
  b.className = 'badge' + (on ? '' : ' offline');
}

async function syncFromServer() {
  try {
    const b = document.getElementById('syncBadge');
    b.textContent='↻ Syncing'; b.className='badge syncing';
    const data = await apiFetch('/tasks');
    if (data.success && Array.isArray(data.tasks)) {
      const sm = Object.fromEntries(data.tasks.map(t=>[t.id,t]));
      const lm = Object.fromEntries(state.tasks.map(t=>[t.id,t]));
      const ids = new Set([...Object.keys(sm),...Object.keys(lm)]);
      state.tasks = [];
      for (const id of ids) {
        const s=sm[id], l=lm[id];
        if (s&&l) state.tasks.push(new Date(l.updatedAt||0)>=new Date(s.updatedAt||0)?l:s);
        else state.tasks.push(l||s);
      }
      lsSave(state.tasks); renderTasks(); renderTagFilterBar();
    }
    b.textContent='● Live'; b.className='badge';
  } catch {}
}

// ── Snapshot/Undo ─────────────────────────────────────────
function snapshot() {
  state.undoStack.push(JSON.parse(JSON.stringify(state.tasks)));
  if (state.undoStack.length>20) state.undoStack.shift();
  document.getElementById('undoBtn').disabled=false;
}

function undo() {
  if (!state.undoStack.length) return;
  state.tasks=state.undoStack.pop(); lsSave(state.tasks); renderTasks(); renderTagFilterBar();
  setStatus('Undone','success');
  if (!state.undoStack.length) document.getElementById('undoBtn').disabled=true;
  syncAllToServer();
}

async function syncAllToServer() {
  try {
    await apiFetch('/tasks',{method:'DELETE'});
    for (const t of state.tasks) await apiFetch('/tasks',{method:'POST',body:JSON.stringify(t)});
  } catch {}
}

// ── CRUD ──────────────────────────────────────────────────
async function addTask() {
  const text = document.getElementById('taskInput').value.trim();
  if (!text) return;
  const priority = document.getElementById('prioritySelect').value;
  const dueDate  = document.getElementById('dueDateInput').value || null;
  const tags = [...state.pendingTags];
  snapshot();
  const task = {
    id: Date.now().toString(), text, completed:false, priority, dueDate,
    tags, reminded:false, createdAt:new Date().toISOString(), updatedAt:new Date().toISOString()
  };
  state.tasks.unshift(task); lsSave(state.tasks);
  state.pendingTags=[];
  document.getElementById('taskInput').value='';
  document.getElementById('dueDateInput').value='';
  document.getElementById('tagInput').value='';
  renderTagPreview('tagPreview', state.pendingTags, true);
  renderTasks(); renderTagFilterBar();
  setStatus('Task added ✓','success');
  try { await apiFetch('/tasks',{method:'POST',body:JSON.stringify(task)}); }
  catch { setStatus('Saved locally','error'); }
}

async function toggleTask(id) {
  snapshot();
  const t = state.tasks.find(t=>t.id===id); if (!t) return;
  t.completed=!t.completed; t.updatedAt=new Date().toISOString();
  lsSave(state.tasks); renderTasks();
  try { await apiFetch('/tasks/'+id,{method:'PUT',body:JSON.stringify({completed:t.completed,updatedAt:t.updatedAt})}); } catch {}
}

async function deleteTask(id) {
  snapshot(); state.tasks=state.tasks.filter(t=>t.id!==id);
  lsSave(state.tasks); renderTasks(); renderTagFilterBar();
  setStatus('Deleted','success');
  try { await apiFetch('/tasks/'+id,{method:'DELETE'}); } catch {}
}

function openEdit(id) {
  const t = state.tasks.find(t=>t.id===id); if (!t) return;
  state.editingId=id;
  state.editPendingTags=[...(t.tags||[])];
  document.getElementById('editInput').value=t.text;
  document.getElementById('editPriority').value=t.priority||'medium';
  document.getElementById('editDueDate').value=t.dueDate||'';
  document.getElementById('editTagInput').value='';
  renderTagPreview('editTagPreview', state.editPendingTags, false);
  document.getElementById('editModal').classList.add('open');
  document.getElementById('editInput').focus();
}

async function saveEdit() {
  const id=state.editingId; if (!id) return;
  const text=document.getElementById('editInput').value.trim(); if (!text) return;
  const priority=document.getElementById('editPriority').value;
  const dueDate=document.getElementById('editDueDate').value||null;
  const tags=[...state.editPendingTags];
  snapshot();
  const t=state.tasks.find(t=>t.id===id);
  if (t) { t.text=text; t.priority=priority; t.dueDate=dueDate; t.tags=tags; t.reminded=false; t.updatedAt=new Date().toISOString(); }
  lsSave(state.tasks); closeModal(); renderTasks(); renderTagFilterBar();
  setStatus('Updated ✓','success');
  try { await apiFetch('/tasks/'+id,{method:'PUT',body:JSON.stringify({text,priority,dueDate,tags,reminded:false,updatedAt:t.updatedAt})}); } catch {}
}

async function clearCompleted() {
  const done=state.tasks.filter(t=>t.completed); if (!done.length) return;
  snapshot(); state.tasks=state.tasks.filter(t=>!t.completed);
  lsSave(state.tasks); renderTasks(); renderTagFilterBar();
  setStatus('Cleared '+done.length+' task(s)','success');
  for (const t of done) { try { await apiFetch('/tasks/'+t.id,{method:'DELETE'}); } catch {} }
}

// ── Tags ──────────────────────────────────────────────────
function tagClass(tag) { return TAG_COLORS[tag.toLowerCase()] || 'tag-default'; }

function addTagToList(tag, isEdit) {
  tag = tag.trim().toLowerCase().replace(/[^a-z0-9\-_]/g,'');
  if (!tag) return;
  const list = isEdit ? state.editPendingTags : state.pendingTags;
  if (!list.includes(tag)) { list.push(tag); }
  const previewId = isEdit ? 'editTagPreview' : 'tagPreview';
  renderTagPreview(previewId, list, !isEdit);
}

function removeTag(tag, isEdit) {
  if (isEdit) state.editPendingTags=state.editPendingTags.filter(t=>t!==tag);
  else state.pendingTags=state.pendingTags.filter(t=>t!==tag);
  renderTagPreview(isEdit?'editTagPreview':'tagPreview', isEdit?state.editPendingTags:state.pendingTags, !isEdit);
}

function renderTagPreview(containerId, tags, isAdd) {
  const container = document.getElementById(containerId);
  container.innerHTML = '';
  tags.forEach(tag => {
    const pill = document.createElement('span');
    pill.className = 'tag-pill '+tagClass(tag);
    pill.innerHTML = `#${tag} <span class="remove-tag" data-tag="${tag}">✕</span>`;
    pill.querySelector('.remove-tag').addEventListener('click', () => removeTag(tag, !isAdd));
    container.appendChild(pill);
  });
}

function getAllTags() {
  const set = new Set();
  state.tasks.forEach(t => (t.tags||[]).forEach(tag=>set.add(tag)));
  return [...set];
}

function renderTagFilterBar() {
  const bar = document.getElementById('tagFilterBar');
  const tags = getAllTags();
  bar.innerHTML = '';
  if (!tags.length) return;
  const label = document.createElement('span');
  label.style.cssText='font-size:.75rem;color:var(--text-muted);padding:4px 0;line-height:2';
  label.textContent='Filter by tag:';
  bar.appendChild(label);
  tags.forEach(tag => {
    const pill = document.createElement('button');
    pill.className = 'tag-filter-pill' + (state.activeTagFilter===tag?' active':'');
    pill.textContent = '#'+tag;
    pill.addEventListener('click', () => {
      state.activeTagFilter = state.activeTagFilter===tag ? null : tag;
      renderTagFilterBar(); renderTasks();
    });
    bar.appendChild(pill);
  });
  if (state.activeTagFilter) {
    const clear = document.createElement('button');
    clear.className='tag-filter-pill';
    clear.style.color='var(--red)';
    clear.textContent='✕ clear';
    clear.addEventListener('click', () => { state.activeTagFilter=null; renderTagFilterBar(); renderTasks(); });
    bar.appendChild(clear);
  }
}

function setupTagInput(inputId, isEdit) {
  const input = document.getElementById(inputId);
  const sugId = isEdit ? null : 'tagSuggestions';
  input.addEventListener('keydown', e => {
    if (e.key==='Enter'||e.key===','||e.key===' ') {
      e.preventDefault();
      addTagToList(input.value, isEdit);
      input.value='';
      if (sugId) document.getElementById(sugId).classList.remove('open');
    }
  });
  if (sugId) {
    input.addEventListener('input', () => {
      const val=input.value.toLowerCase();
      const sug=document.getElementById(sugId);
      const matches=PRESET_TAGS.filter(t=>t.startsWith(val)&&val.length>0);
      if (matches.length) {
        sug.innerHTML=''; sug.classList.add('open');
        matches.forEach(m=>{
          const el=document.createElement('div');
          el.className='tag-suggestion-item'; el.textContent='#'+m;
          el.addEventListener('click',()=>{ addTagToList(m,false); input.value=''; sug.classList.remove('open'); });
          sug.appendChild(el);
        });
      } else { sug.classList.remove('open'); }
    });
    document.addEventListener('click', e => {
      if (!input.contains(e.target)) document.getElementById(sugId).classList.remove('open');
    });
  }
  input.addEventListener('blur', () => {
    setTimeout(()=>{ if (input.value.trim()) { addTagToList(input.value,isEdit); input.value=''; } },200);
  });
}

// ── Reminders ────────────────────────────────────────────
function checkReminders() {
  state.snoozed = snoozeLoad();
  const now = new Date();
  const today = now.toISOString().split('T')[0];
  const todayTasks = state.tasks.filter(t =>
    !t.completed && t.dueDate &&
    (t.dueDate === today || t.dueDate < today) &&
    !t.reminded &&
    (!state.snoozed[t.id] || new Date(state.snoozed[t.id]) <= now)
  );
  if (todayTasks.length > 0) {
    const task = todayTasks[0];
    state.currentReminderTaskId = task.id;
    const overdue = task.dueDate < today;
    const modal = document.getElementById('reminderModal');
    document.getElementById('reminderModalText').textContent =
      (overdue ? '⚠ OVERDUE: ' : '📅 Due today: ') + '"' + task.text + '"';
    modal.classList.add('open');
    // Also show banner for others
    if (todayTasks.length > 1) {
      const banner = document.getElementById('reminderBanner');
      document.getElementById('reminderText').textContent =
        (todayTasks.length-1) + ' more task(s) due today or overdue!';
      banner.style.display='flex';
    }
  }
}

function markReminded(id) {
  const t = state.tasks.find(t=>t.id===id); if (!t) return;
  t.reminded=true; t.updatedAt=new Date().toISOString();
  lsSave(state.tasks);
  try { apiFetch('/tasks/'+id,{method:'PUT',body:JSON.stringify({reminded:true,updatedAt:t.updatedAt})}); } catch {}
}

function snoozeTask(id) {
  const snoozeUntil = new Date(Date.now()+60*60*1000).toISOString();
  state.snoozed[id]=snoozeUntil; snoozeSave();
}

// ── Filters ───────────────────────────────────────────────
function filteredTasks() {
  const today = new Date().toISOString().split('T')[0];
  const q = state.searchQuery.toLowerCase();
  return state.tasks.filter(t => {
    if (state.activeTagFilter && !(t.tags||[]).includes(state.activeTagFilter)) return false;
    if (q && !t.text.toLowerCase().includes(q) && !(t.tags||[]).some(tag=>tag.includes(q))) return false;
    switch(state.filter) {
      case 'active':    return !t.completed;
      case 'completed': return t.completed;
      case 'high':      return t.priority==='high';
      case 'overdue':   return t.dueDate&&t.dueDate<today&&!t.completed;
      default:          return true;
    }
  });
}

// ── Render ────────────────────────────────────────────────
function renderTasks() {
  const list=document.getElementById('taskList');
  const empty=document.getElementById('emptyState');
  const counter=document.getElementById('taskCount');
  const tasks=filteredTasks();
  const remaining=state.tasks.filter(t=>!t.completed).length;
  counter.textContent=remaining+' remaining';
  Array.from(list.querySelectorAll('.task-item')).forEach(el=>el.remove());
  if (!tasks.length) { empty.classList.add('visible'); return; }
  empty.classList.remove('visible');
  const today=new Date().toISOString().split('T')[0];
  tasks.forEach(task => {
    const el=document.createElement('div');
    const overdue=task.dueDate&&task.dueDate<today&&!task.completed;
    const dueToday=task.dueDate&&task.dueDate===today&&!task.completed;
    el.className='task-item priority-'+(task.priority||'medium')+(task.completed?' completed':'')+(overdue?' overdue-item':'');
    el.dataset.id=task.id;
    const dueTxt = task.dueDate
      ? `<span class="task-due${overdue?' overdue':dueToday?' today':''}">${overdue?'⚠ Overdue':dueToday?'⏰ Today':'📅 '+formatDate(task.dueDate)}</span>` : '';
    const tagsTxt = (task.tags||[]).length
      ? `<div class="task-tags">${(task.tags).map(tag=>`<span class="task-tag ${tagClass(tag)}">#${tag}</span>`).join('')}</div>` : '';
    const reminderDot = (overdue||dueToday)&&!task.completed ? '<span class="reminder-dot"></span>' : '';
    el.innerHTML=`
      <input type="checkbox" class="task-check" ${task.completed?'checked':''}/>
      <div class="task-body">
        <div class="task-text">${escHtml(task.text)}${reminderDot}</div>
        <div class="task-meta">
          <span class="task-priority ${task.priority||'medium'}">${task.priority||'medium'}</span>
          ${dueTxt}
        </div>
        ${tagsTxt}
      </div>
      <div class="task-actions">
        <button class="action-btn edit" title="Edit">✎</button>
        <button class="action-btn delete" title="Delete">✕</button>
      </div>`;
    el.querySelector('.task-check').addEventListener('change',()=>toggleTask(task.id));
    el.querySelector('.action-btn.edit').addEventListener('click',()=>openEdit(task.id));
    el.querySelector('.action-btn.delete').addEventListener('click',()=>deleteTask(task.id));
    list.appendChild(el);
  });
}

function escHtml(s){ return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function formatDate(iso){ const[y,m,d]=iso.split('-'); return d+'/'+m+'/'+y; }
function closeModal(){ document.getElementById('editModal').classList.remove('open'); state.editingId=null; }

let stTimer;
function setStatus(msg,type=''){
  const el=document.getElementById('statusText');
  el.textContent=msg; el.className=type;
  clearTimeout(stTimer); stTimer=setTimeout(()=>{el.textContent='Ready';el.className='';},3000);
}

// ── Init ──────────────────────────────────────────────────
async function init() {
  state.tasks=lsLoad(); renderTasks(); renderTagFilterBar();
  await syncFromServer();
  setStatus('Ready','success');
  // Check reminders on load and every 5 minutes
  checkReminders();
  setInterval(checkReminders, 5*60*1000);
  setInterval(syncFromServer, 30*1000);
}

// ── Events ────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded',()=>{
  init();
  setupTagInput('tagInput', false);
  setupTagInput('editTagInput', true);

  document.getElementById('addBtn').addEventListener('click',addTask);
  document.getElementById('taskInput').addEventListener('keydown',e=>{ if(e.key==='Enter') addTask(); });
  document.getElementById('undoBtn').addEventListener('click',undo);
  document.getElementById('clearCompletedBtn').addEventListener('click',clearCompleted);

  document.querySelectorAll('.filter-btn').forEach(btn=>{
    btn.addEventListener('click',()=>{
      document.querySelectorAll('.filter-btn').forEach(b=>b.classList.remove('active'));
      btn.classList.add('active'); state.filter=btn.dataset.filter; renderTasks();
    });
  });

  document.getElementById('searchInput').addEventListener('input',e=>{
    state.searchQuery=e.target.value; renderTasks();
  });

  document.getElementById('saveEditBtn').addEventListener('click',saveEdit);
  document.getElementById('cancelEditBtn').addEventListener('click',closeModal);
  document.getElementById('editInput').addEventListener('keydown',e=>{
    if(e.key==='Enter') saveEdit(); if(e.key==='Escape') closeModal();
  });
  document.getElementById('editModal').addEventListener('click',e=>{
    if(e.target===document.getElementById('editModal')) closeModal();
  });

  // Reminder modal
  document.getElementById('reminderOkBtn').addEventListener('click',()=>{
    if (state.currentReminderTaskId) markReminded(state.currentReminderTaskId);
    document.getElementById('reminderModal').classList.remove('open');
    state.currentReminderTaskId=null;
    checkReminders(); // check if more tasks
  });
  document.getElementById('reminderSnoozeBtn').addEventListener('click',()=>{
    if (state.currentReminderTaskId) snoozeTask(state.currentReminderTaskId);
    document.getElementById('reminderModal').classList.remove('open');
    state.currentReminderTaskId=null;
    setStatus('Snoozed for 1 hour','success');
  });
  document.getElementById('reminderClose').addEventListener('click',()=>{
    document.getElementById('reminderBanner').style.display='none';
  });

  window.addEventListener('online',()=>{ setOnline(true); syncFromServer(); });
  window.addEventListener('offline',()=>setOnline(false));
});
