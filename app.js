import { firebaseConfig, isFirebaseConfigured } from './firebase-config.js';

const STORAGE_KEY = 'ten-year-todo-v1';
const STICKY_CLOCK_KEY = 'ten-year-todo-sticky-clock';
const state = { tasks: [], sort: 'importance', schedule: null, user: null, remote: false, unsubscribe: null, pendingWrites: 0, writeQueue: Promise.resolve() };
const $ = (id) => document.getElementById(id);
const els = {
  today: $('today-label'), subtitle: $('today-subtitle'), month: $('date-month'), day: $('date-day'), weekday: $('date-weekday'), history: $('history-list'),
  historyCount: $('history-count'), taskCount: $('task-count'), tasks: $('task-list'), form: $('task-form'), title: $('task-title'), importance: $('task-importance'), minutes: $('task-minutes'), sort: $('sort-select'),
  status: $('sync-status'), dialog: $('settings-dialog'), email: $('email-input'), password: $('password-input'), authMessage: $('auth-message'), authView: $('auth-view'), signedView: $('signed-in-view'), account: $('account-email')
};
function importanceColor(value){const ratio=(Math.max(1,Math.min(10,Number(value)))-1)/9;const hue=220*(1-ratio);return `hsl(${hue} 72% 48%)`;}
function fillImportanceOptions(select){select.innerHTML=Array.from({length:10},(_,i)=>{const value=10-i;return `<option value="${value}">${value}</option>`;}).join('');}
fillImportanceOptions(els.importance);
fillImportanceOptions($('edit-importance'));
els.importance.value = '5';
function colorImportanceSelect(select){const update=()=>{select.style.color=importanceColor(select.value);};select.addEventListener('change',update);update();}
colorImportanceSelect(els.importance);
colorImportanceSelect($('edit-importance'));
const now = new Date();
const keyForDate = (date) => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
const todayKey = keyForDate(now);
let calendarMonth = new Date(now.getFullYear(), now.getMonth(), 1);
let selectedCalendarDate = null;
const weekday = new Intl.DateTimeFormat('ja-JP',{weekday:'long'}).format(now);
const clock = document.createElement('time');
clock.id = 'live-clock';
clock.className = 'live-clock';
clock.setAttribute('aria-label', '現在時刻');
document.getElementById('clock-container').append(clock);
const updateClock = () => {
  const current = new Date();
  clock.dateTime = current.toISOString();
  clock.textContent = new Intl.DateTimeFormat('ja-JP',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(current);
};
updateClock();
setInterval(updateClock, 1000);
els.month.textContent = `${now.getMonth()+1}月`;
els.day.textContent = now.getDate();
els.weekday.textContent = weekday.replace('曜日','');
const stickyClockToggle = $('sticky-clock-toggle');
function applyStickyClock(enabled){document.querySelector('.date-panel').classList.toggle('date-panel-sticky',enabled);stickyClockToggle.checked=enabled;localStorage.setItem(STICKY_CLOCK_KEY,enabled?'on':'off');}
applyStickyClock(localStorage.getItem(STICKY_CLOCK_KEY)!=='off');
stickyClockToggle.addEventListener('change',()=>applyStickyClock(stickyClockToggle.checked));

function readLocal(){ try { const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); return Array.isArray(data.tasks) ? data.tasks : []; } catch { return []; } }
function saveLocal(){ localStorage.setItem(STORAGE_KEY, JSON.stringify({tasks: state.tasks})); }
function setStatus(text, kind=''){ els.status.className = `sync-status ${kind}`; els.status.querySelector('span').textContent=text; }
function setTasks(tasks){ state.tasks = tasks.filter(t => t && t.id && t.title && t.date).map(t => ({importance:2, minutes:30, done:false, ...t})); saveLocal(); render(); }
function escapeHTML(value){ return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function taskTags(task){return Array.isArray(task.tags)?task.tags.filter(t=>typeof t==='string'):[];}
const presetTags=['MacBook使用','家でやる','ChatGPT使用'];
function setupTagChoices(inputId){const input=$(inputId),choices=document.createElement('div');choices.className='tag-choices';choices.setAttribute('aria-label','タグを選択');presetTags.forEach(tag=>{const button=document.createElement('button');button.type='button';button.textContent=tag;button.setAttribute('aria-pressed','false');button.addEventListener('click',()=>{const tags=parseTags(input.value);input.value=(tags.includes(tag)?tags.filter(t=>t!==tag):[...tags,tag]).join('、');input.dispatchEvent(new Event('input'));});choices.append(button);});input.before(choices);const update=()=>choices.querySelectorAll('button').forEach(button=>button.setAttribute('aria-pressed',String(parseTags(input.value).includes(button.textContent))));input.addEventListener('input',update);update();}
setupTagChoices('task-tags');setupTagChoices('edit-tags');
function parseTags(value){return [...new Set(value.split(/[,、\n]/).map(t=>t.trim()).filter(Boolean))];}
function refreshTagFilter(){const select=$('tag-filter'),selected=select.value;const tags=[...new Set(state.tasks.filter(t=>t.date===todayKey).flatMap(taskTags))].sort((a,b)=>a.localeCompare(b,'ja'));select.innerHTML='<option value="">すべてのタグ</option>'+tags.map(tag=>`<option value="${escapeHTML(tag)}">${escapeHTML(tag)}</option>`).join('');select.value=tags.includes(selected)?selected:'';}
$('tag-filter').addEventListener('change',()=>renderTasks());
function displayTasks(){ return state.tasks.filter(t=>t.date===todayKey&&(!$('tag-filter').value||taskTags(t).includes($('tag-filter').value))).sort((a,b)=>{if(a.done!==b.done)return Number(a.done)-Number(b.done);if(a.done){const aTime=Date.parse(a.doneAt)||0,bTime=Date.parse(b.doneAt)||0;return aTime-bTime||a.createdAt-b.createdAt;}return state.sort==='importance' ? (b.importance-a.importance || a.createdAt-b.createdAt) : state.sort==='time' ? (a.minutes-b.minutes || b.importance-a.importance) : a.createdAt-b.createdAt;}); }
function carryOverOpenTasks(){const alreadyCarriedToday=new Set(state.tasks.filter(t=>t.date===todayKey&&t.carriedFrom).map(t=>t.carriedFrom));const hasLaterCopy=new Set(state.tasks.filter(t=>t.carriedFrom).map(t=>t.carriedFrom));const pending=state.tasks.filter(t=>t.date<todayKey&&!t.done&&!hasLaterCopy.has(t.id)&&!alreadyCarriedToday.has(t.id));for(const task of pending){state.tasks.push({...task,id:makeId(),date:todayKey,done:false,doneAt:null,createdAt:Date.now(),carriedFrom:task.id});}return pending.length;}
function render(){ renderTasks(); renderHistory(); renderCalendar(); }
function formatCompletionTime(value){if(!value)return '';const date=new Date(value);if(Number.isNaN(date.getTime()))return '';return new Intl.DateTimeFormat('ja-JP',{hour:'2-digit',minute:'2-digit',hour12:false}).format(date);}
function completionMarkup(task){if(!task.done)return '';const time=task.doneAt?formatCompletionTime(task.doneAt):'時刻記録なし';return `<span class="completion-time">✓ ${time} 達成</span>`;}
const timerTask = $('timer-task'), timerMinutes = $('timer-minutes');
const timerStart = $('timer-start'), timerStatus = $('timer-status');
let deadline = 0, pausedMs = null, overtime = false, timerInterval, sound;

function updateTimerTasks(tasks) {
  const selected = timerTask.value;
  const options = tasks.filter(t => !t.done).map(t => new Option(t.title + '（' + t.minutes + '分）', t.id));
  timerTask.replaceChildren(new Option('時間を指定', ''), ...options);
  if (options.some(option => option.value === selected)) {
    timerTask.value = selected;
    if (!deadline && pausedMs === null) loadTaskMinutes();
  }
}
function showTime(ms) {
  const seconds = Math.abs(Math.ceil(ms / 1000));
  $('remaining').textContent = (overtime ? '+' : '') + String(Math.floor(seconds / 60)).padStart(2,'0') + ':' + String(seconds % 60).padStart(2,'0');
}
function stopTimer() {
  clearAlert();
  clearInterval(timerInterval);
  deadline = 0;
  pausedMs = null;
  overtime = false;
  $('remaining').classList.remove('overtime');
  $('remaining').setAttribute('aria-label','残り時間');
  timerTask.disabled = timerMinutes.disabled = $('one-minute').disabled = false;
  timerStart.textContent = '開始';
  timerStatus.textContent = '';
}
function previewTimer() {
  timerStatus.textContent = '';
  showTime(timerMinutes.validity.valid ? timerMinutes.valueAsNumber * 60000 : 0);
}
function loadTaskMinutes() {
  const task = state.tasks.find(t => t.id === timerTask.value);
  if (task) timerMinutes.value = task.minutes;
  previewTimer();
}
function tickTimer() {
  updateTimer(Date.now());
}
function updateTimer(now) {
  if (!deadline) return;
  const left = deadline - now;
  if (left > 0 || overtime) return showTime(left);
  overtime = true;
  $('remaining').classList.add('overtime');
  $('remaining').setAttribute('aria-label','超過時間');
  showTime(left);
  timerStatus.textContent = '時間になりました';
  playAlert();
  alertRepeats = [800, 1600].map(delay => setTimeout(playAlert, delay));
}
let alertRepeats = [];
function clearAlert() {
  alertRepeats.forEach(clearTimeout);
  alertRepeats = [];
}
function playAlert() {
  if (sound?.state === 'running') {
    const tone = sound.createOscillator(), volume = sound.createGain();
    tone.frequency.value = 880;
    volume.gain.setValueAtTime(0.15,sound.currentTime);
    volume.gain.exponentialRampToValueAtTime(0.001,sound.currentTime + 1);
    tone.connect(volume).connect(sound.destination);
    tone.start();
    tone.stop(sound.currentTime + 1);
  }
}
function runTimer(ms) {
  clearAlert();
  try {
    sound ??= new (window.AudioContext || window.webkitAudioContext)();
    sound.resume().catch(()=>{});
  } catch {}
  deadline = Date.now() + ms;
  pausedMs = null;
  timerTask.disabled = timerMinutes.disabled = $('one-minute').disabled = true;
  timerStart.textContent = '一時停止';
  timerStatus.textContent = '';
  timerInterval = setInterval(tickTimer,250);
  tickTimer();
}
timerTask.addEventListener('change', loadTaskMinutes);
timerMinutes.addEventListener('input', () => { timerTask.value = ''; previewTimer(); });
$('timer').addEventListener('submit', event => {
  event.preventDefault();
  if (!deadline) return runTimer(pausedMs ?? timerMinutes.valueAsNumber * 60000);
  const now = Date.now();
  updateTimer(now);
  pausedMs = deadline - now;
  deadline = 0;
  clearInterval(timerInterval);
  showTime(pausedMs);
  timerStart.textContent = '再開';
});
$('one-minute').addEventListener('click', () => {
  runTimer(60000);
  timerStatus.textContent = '1分タイマー';
});
$('timer-reset').addEventListener('click', () => { stopTimer(); loadTaskMinutes(); });
document.addEventListener('visibilitychange', tickTimer);

function renderTasks(){ refreshTagFilter(); const tasks=displayTasks(); updateTimerTasks(tasks); els.taskCount.textContent=`${tasks.length}件`; $('clear-schedule').hidden=!state.schedule; $('schedule-summary').hidden=!state.schedule; if(state.schedule)$('schedule-summary').textContent=`${state.schedule.start} 開始 · ${state.schedule.slots.length}件を ${state.schedule.end} までに予定`; if(!tasks.length){els.tasks.innerHTML='<div class="empty-tasks"><span class="empty-symbol">✳</span>表示するタスクはありません。</div>';return;} const slotsByTaskId=new Map((state.schedule?.slots||[]).map(slot=>[slot.taskId,slot]));els.tasks.innerHTML=tasks.map(t=>{const slot=slotsByTaskId.get(t.id);return `<article class="task-item ${t.done?'completed':''}" data-id="${escapeHTML(t.id)}">${slot?`<div class="schedule-time">${slot.start}<span>↓</span>${slot.end}</div>`:''}<button class="check-button" data-action="toggle" aria-label="${t.done?'未完了にする':'完了にする'}">${t.done?'✓':''}</button><div class="task-content"><div class="task-title">${escapeHTML(t.title)}</div><div class="task-meta"><span class="importance-badge" style="--importance-color:${importanceColor(t.importance)}" aria-label="重要度 ${t.importance}/10">${t.importance}</span><span class="task-time">◷ ${t.minutes}分</span>${t.carriedFrom?'<span class="carryover-label">繰越</span>':''}${completionMarkup(t)}<span class="task-tags">${taskTags(t).map(tag=>`<span class="task-tag">${escapeHTML(tag)}</span>`).join('')}</span></div></div><div class="task-actions"><button class="small-action" data-action="edit" aria-label="編集">✎</button><button class="small-action" data-action="delete" aria-label="削除">×</button></div></article>`;}).join(''); }
function renderHistory(){ const records={}; for(const t of state.tasks){if(t.date.slice(5)===todayKey.slice(5) && t.date!==todayKey){const year=t.date.slice(0,4);(records[year] ||= []).push(t);}} const years=Object.keys(records).sort((a,b)=>b-a); els.historyCount.textContent=`${years.length}年`; if(!years.length){els.history.innerHTML='<div class="empty-history">この日付の過去の記録は、ここに並びます。</div>';return;} els.history.innerHTML=years.map(year=>{const list=records[year].sort((a,b)=>b.importance-a.importance);const done=list.filter(x=>x.done).length;return `<div class="history-row"><span class="history-year">${year}年</span><div class="history-items">${list.map(t=>`<div class="history-item ${t.done?'done':''}"><span class="importance-badge history-importance" style="--importance-color:${importanceColor(t.importance)}" aria-label="重要度 ${t.importance}/10">${t.importance}</span> ${escapeHTML(t.title)} <span class="task-time">· ${t.minutes}分</span>${t.done?` ${completionMarkup(t)}`:''}</div>`).join('')}</div><span class="history-stat">${done}/${list.length} 完了</span></div>`;}).join(''); }
function renderCalendar(){const year=calendarMonth.getFullYear(),month=calendarMonth.getMonth();$('calendar-month-label').textContent=new Intl.DateTimeFormat('ja-JP',{year:'numeric',month:'long'}).format(calendarMonth);$('calendar-next').disabled=year===now.getFullYear()&&month===now.getMonth();const weekdays=['日','月','火','水','木','金','土'];const offset=new Date(year,month,1).getDay();const daysInMonth=new Date(year,month+1,0).getDate();const cells=Array.from({length:offset},()=>'<span class="calendar-blank" aria-hidden="true"></span>');for(let day=1;day<=daysInMonth;day++){const dateKey=keyForDate(new Date(year,month,day));const hasRecords=state.tasks.some(t=>t.date===dateKey);const selected=dateKey===selectedCalendarDate;cells.push(`<button class="calendar-day ${hasRecords?'has-records':''} ${selected?'selected':''}" type="button" data-date="${dateKey}" ${hasRecords?'':'disabled'} aria-label="${year}年${month+1}月${day}日${hasRecords?'、記録あり':''}">${day}${hasRecords?'<i></i>':''}</button>`);} $('calendar-grid').innerHTML=weekdays.map(d=>`<span class="calendar-weekday">${d}</span>`).join('')+cells.join('');const recordsBox=$('calendar-records');if(!selectedCalendarDate){recordsBox.innerHTML='<p class="calendar-hint">● のある日付を選ぶと、その日の記録を表示します。</p>';return;}const selectedTasks=state.tasks.filter(t=>t.date===selectedCalendarDate).sort((a,b)=>b.importance-a.importance);const selectedDate=new Date(`${selectedCalendarDate}T00:00:00`);recordsBox.innerHTML=`<h3>${new Intl.DateTimeFormat('ja-JP',{year:'numeric',month:'long',day:'numeric',weekday:'long'}).format(selectedDate)}</h3>${selectedTasks.length?`<div class="calendar-task-list">${selectedTasks.map(t=>`<div class="calendar-task ${t.done?'done':''}"><span class="importance-badge" style="--importance-color:${importanceColor(t.importance)}">${t.importance}</span><span class="calendar-task-title">${escapeHTML(t.title)}</span><span class="task-time">${t.minutes}分</span>${completionMarkup(t)}</div>`).join('')}</div>`:'<p class="calendar-hint">この日の記録はありません。</p>'}`;}
function makeId(){ return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`; }
els.form.addEventListener('submit', async e=>{e.preventDefault();const title=els.title.value.trim(), minutes=els.minutes.value.trim()===''?20:Number(els.minutes.value); if(!title||!Number.isInteger(minutes)||minutes<1||minutes>10080)return;const task={id:makeId(),title,importance:Number(els.importance.value),minutes,done:false,date:todayKey,createdAt:Date.now()};task.tags=parseTags($('task-tags').value);state.tasks.push(task);$('task-tags').value='';$('task-tags').dispatchEvent(new Event('input'));els.title.value='';els.minutes.value='20';els.importance.value='5';els.importance.dispatchEvent(new Event('change'));await persist();render();els.title.focus();});
els.sort.addEventListener('change',()=>{state.sort=els.sort.value;renderTasks();});
$('calendar-prev').addEventListener('click',()=>{calendarMonth=new Date(calendarMonth.getFullYear(),calendarMonth.getMonth()-1,1);renderCalendar();});
$('calendar-next').addEventListener('click',()=>{const next=new Date(calendarMonth.getFullYear(),calendarMonth.getMonth()+1,1);if(next<=new Date(now.getFullYear(),now.getMonth(),1)){calendarMonth=next;renderCalendar();}});
$('calendar-grid').addEventListener('click',e=>{const day=e.target.closest('[data-date]');if(!day||day.disabled)return;selectedCalendarDate=day.dataset.date;renderCalendar();});
const scheduleDialog=$('schedule-dialog');
function buildSchedule(start){const [hour,minute]=start.split(':').map(Number);let cursor=hour*60+minute;const slots=displayTasks().filter(t=>!t.done).map(t=>{const begin=cursor;cursor+=t.minutes;return {taskId:t.id,start:`${String(Math.floor(begin/60)%24).padStart(2,'0')}:${String(begin%60).padStart(2,'0')}`,end:`${String(Math.floor(cursor/60)%24).padStart(2,'0')}:${String(cursor%60).padStart(2,'0')}`};});return {start,end:`${String(Math.floor(cursor/60)%24).padStart(2,'0')}:${String(cursor%60).padStart(2,'0')}`,slots};}
$('schedule-button').addEventListener('click',()=>{const d=new Date();d.setMinutes(Math.ceil(d.getMinutes()/5)*5,0,0);$('schedule-start').value=`${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;$('schedule-message').textContent='';scheduleDialog.showModal();});
$('create-schedule').addEventListener('click',()=>{const start=$('schedule-start').value;if(!start){$('schedule-message').textContent='開始時刻を選んでください。';return;}if(!displayTasks().some(t=>!t.done)){$('schedule-message').textContent='スケジュールする未完了タスクがありません。';return;}state.schedule=buildSchedule(start);scheduleDialog.close();renderTasks();});
$('cancel-schedule').addEventListener('click',()=>scheduleDialog.close());
$('clear-schedule').addEventListener('click',()=>{state.schedule=null;renderTasks();});
const editDialog = $('edit-dialog');
let editingTaskId = null;
const deleteDialog = $('delete-dialog');
let deletingTaskId = null;
els.tasks.addEventListener('click',async e=>{const button=e.target.closest('[data-action]');if(!button)return;const item=button.closest('[data-id]'), task=state.tasks.find(t=>t.id===item?.dataset.id);if(!task)return;switch(button.dataset.action){case'toggle':task.done=!task.done;task.doneAt=task.done?new Date().toISOString():null;await persist();render();break;case'delete':deletingTaskId=task.id;$('delete-task-name').textContent=`「${task.title}」をタスクリストから消去します。この操作は取り消せません。`;deleteDialog.showModal();break;case'edit':editingTaskId=task.id;$('edit-title').value=task.title;$('edit-importance').value=String(Math.max(1,Math.min(10,Number(task.importance)||1)));$('edit-minutes').value=String(task.minutes);$('edit-tags').value=taskTags(task).join('、');$('edit-tags').dispatchEvent(new Event('input'));$('edit-message').textContent='';editDialog.showModal();$('edit-title').focus();break;}});
$('confirm-delete').addEventListener('click',async()=>{if(!deletingTaskId)return;state.tasks=state.tasks.filter(t=>t.id!==deletingTaskId);await persist();render();deletingTaskId=null;deleteDialog.close();});
$('cancel-delete').addEventListener('click',()=>{deletingTaskId=null;deleteDialog.close();});
$('edit-form').addEventListener('submit',async e=>{e.preventDefault();const task=state.tasks.find(t=>t.id===editingTaskId);if(!task)return;const title=$('edit-title').value.trim(),minutes=Number($('edit-minutes').value),importance=Number($('edit-importance').value);if(!title){$('edit-message').textContent='タスク名を入力してください。';return;}if(!Number.isInteger(minutes)||minutes<1||minutes>10080){$('edit-message').textContent='必要時間は1〜10080分で入力してください。';return;}if(!Number.isInteger(importance)||importance<1||importance>10){$('edit-message').textContent='重要度は1〜10で選んでください。';return;}task.title=title;task.importance=importance;task.minutes=minutes;task.tags=parseTags($('edit-tags').value);await persist();render();editDialog.close();editingTaskId=null;});
$('cancel-edit').addEventListener('click',()=>{editingTaskId=null;editDialog.close();});
function download(name, type, content){const blob=new Blob([content],{type});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('export-json').addEventListener('click',()=>download(`10年ToDo-${todayKey}.json`,'application/json;charset=utf-8',JSON.stringify({version:1,exportedAt:new Date().toISOString(),tasks:state.tasks},null,2)));
$('import-json').addEventListener('click',()=>{$('import-message').textContent='';$('import-json-file').click();});
$('import-json-file').addEventListener('change',async e=>{const file=e.target.files?.[0];if(!file)return;const message=$('import-message');try{const backup=JSON.parse(await file.text());if(!backup||!Array.isArray(backup.tasks))throw new Error('format');const imported=backup.tasks;if(imported.some(t=>!t||typeof t.id!=='string'||!t.id||typeof t.title!=='string'||!t.title.trim()||typeof t.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(t.date)||!Number.isInteger(Number(t.minutes))||Number(t.minutes)<1||!Number.isInteger(Number(t.importance))||Number(t.importance)<1||Number(t.importance)>10))throw new Error('records');const knownIds=new Set(state.tasks.map(t=>t.id));const additions=imported.filter(t=>!knownIds.has(t.id)).map(t=>({importance:2,minutes:30,done:false,...t,title:t.title.trim(),minutes:Number(t.minutes),importance:Number(t.importance),done:Boolean(t.done)}));if(!additions.length){message.textContent='読み込める新しいタスクはありませんでした。';return;}state.tasks.push(...additions);await persist();render();message.textContent=`${additions.length}件のタスクを追加しました。`;e.target.value='';}catch(err){console.error(err);message.textContent=err.message==='format'?'このJSONにはタスク一覧が見つかりません。':'JSONファイルを読み込めませんでした。内容を確認してください。';e.target.value='';}});
$('export-csv').addEventListener('click',()=>{const q=v=>`"${String(v).replaceAll('"','""')}"`;const rows=[['日付','タスク','重要度','必要時間(分)','完了'],...state.tasks.map(t=>[t.date,t.title,t.importance,t.minutes,t.done?'完了':'未完了'])];download(`10年ToDo-${todayKey}.csv`,'text/csv;charset=utf-8','\uFEFF'+rows.map(row=>row.map(q).join(',')).join('\r\n'));});
$('settings-button').addEventListener('click',()=>{els.authMessage.textContent='';els.dialog.showModal();});
const firebasePromise = isFirebaseConfigured ? Promise.all([import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js'),import('https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js'),import('https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js')]).then(([appMod,authMod,dbMod])=>{const app=appMod.initializeApp(firebaseConfig);return {auth:authMod.getAuth(app),db:dbMod.getFirestore(app),authMod,dbMod};}).catch(err=>{console.error(err);setStatus('同期を利用できません','error');return null;}) : Promise.resolve(null);
async function persist(){saveLocal();if(!state.remote||!state.user)return;const userId=state.user.uid;state.pendingWrites++;state.writeQueue=state.writeQueue.catch(()=>{}).then(async()=>{const fb=await firebasePromise;if(!fb||state.user?.uid!==userId)return;await fb.dbMod.setDoc(fb.dbMod.doc(fb.db,'users',userId,'data','tasks'),{tasks:state.tasks,updatedAt:Date.now()});});try{await state.writeQueue;setStatus('同期済み','online');}catch(err){console.error(err);setStatus('同期エラー','error');}finally{state.pendingWrites=Math.max(0,state.pendingWrites-1);}}
async function connectFirebase(){const fb=await firebasePromise;if(!fb){setStatus('この端末に保存');return;}fb.authMod.onAuthStateChanged(fb.auth,async user=>{state.user=user;els.authView.hidden=!!user;els.signedView.hidden=!user;els.account.textContent=user?.email||'';if(state.unsubscribe)state.unsubscribe();if(!user){state.remote=false;setStatus('この端末に保存');return;}state.remote=true;setStatus('同期中','online');const ref=fb.dbMod.doc(fb.db,'users',user.uid,'data','tasks');state.unsubscribe=fb.dbMod.onSnapshot(ref,snap=>{if(state.pendingWrites>0||snap.metadata.hasPendingWrites)return;if(snap.exists()){state.tasks=snap.data().tasks||[];const carriedCount=carryOverOpenTasks();saveLocal();render();if(carriedCount)persist();}else{const carriedCount=carryOverOpenTasks();saveLocal();persist();if(carriedCount)render();}setStatus('同期済み','online');},err=>{console.error(err);setStatus('同期エラー','error');});});}
async function authenticate(kind){if(!isFirebaseConfigured){els.authMessage.textContent='Firebase未設定です。firebase-config.js に設定を入力してください。';return;}const fb=await firebasePromise;if(!fb){els.authMessage.textContent='Firebaseに接続できませんでした。';return;}const email=els.email.value.trim(),password=els.password.value;if(!email||password.length<6){els.authMessage.textContent='メールアドレスと6文字以上のパスワードを入力してください。';return;}try{if(kind==='signin')await fb.authMod.signInWithEmailAndPassword(fb.auth,email,password);else await fb.authMod.createUserWithEmailAndPassword(fb.auth,email,password);els.authMessage.textContent='';}catch(err){els.authMessage.textContent=authError(err.code);}}
function authError(code){return ({'auth/email-already-in-use':'このメールアドレスは登録済みです。','auth/invalid-email':'メールアドレスの形式を確認してください。','auth/weak-password':'パスワードを6文字以上にしてください。','auth/invalid-credential':'メールアドレスまたはパスワードを確認してください。','auth/too-many-requests':'時間をおいてもう一度お試しください。'})[code]||'ログインできませんでした。設定と入力内容を確認してください。';}
$('signin-button').addEventListener('click',()=>authenticate('signin'));$('signup-button').addEventListener('click',()=>authenticate('signup'));$('signout-button').addEventListener('click',async()=>{const fb=await firebasePromise;if(fb)await fb.authMod.signOut(fb.auth);});
state.tasks=readLocal();carryOverOpenTasks();saveLocal();render();connectFirebase();
