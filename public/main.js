// ══════════════════════════════════════════════════════
// SyncWatch — Main Page
// ══════════════════════════════════════════════════════

const $ = id => document.getElementById(id);
const btnCreate = $('btn-create');
const btnJoin = $('btn-join');
const inputName = $('username');
const inputCode = $('room-code');
const msgEl = $('message');
const usePassword = $('use-password');
const passwordField = $('password-field');
const roomPassword = $('room-password');
const avatarPicker = $('avatar-picker');
const historySection = $('history-section');
const historyList = $('history-list');
const themeToggle = $('theme-toggle');

// Password modal
const passwordModal = $('password-modal');
const enterPassword = $('enter-password');
const cancelPassword = $('cancel-password');
const submitPassword = $('submit-password');
const passwordError = $('password-error');

let selectedAvatar = '😀';
let pendingRoomCode = null;

// ── Init ──
inputName.value = localStorage.getItem('sw_name') || '';
selectedAvatar = localStorage.getItem('sw_avatar') || '😀';

// Theme
const savedTheme = localStorage.getItem('sw_theme') || 'dark';
document.body.dataset.theme = savedTheme;
themeToggle.textContent = savedTheme === 'dark' ? '🌙' : '☀️';

themeToggle.onclick = () => {
  const newTheme = document.body.dataset.theme === 'dark' ? 'light' : 'dark';
  document.body.dataset.theme = newTheme;
  localStorage.setItem('sw_theme', newTheme);
  themeToggle.textContent = newTheme === 'dark' ? '🌙' : '☀️';
};

// Avatar picker
document.querySelectorAll('.avatar-opt').forEach(el => {
  if (el.dataset.avatar === selectedAvatar) el.classList.add('selected');
  else el.classList.remove('selected');
  
  el.onclick = () => {
    document.querySelectorAll('.avatar-opt').forEach(e => e.classList.remove('selected'));
    el.classList.add('selected');
    selectedAvatar = el.dataset.avatar;
    localStorage.setItem('sw_avatar', selectedAvatar);
  };
});

// Password toggle
usePassword.onchange = () => {
  passwordField.style.display = usePassword.checked ? 'block' : 'none';
};

// Load history
loadHistory();

function msg(t, ok) {
  msgEl.textContent = t;
  msgEl.className = 'msg-box ' + (ok ? 'msg-ok' : 'msg-err');
  setTimeout(() => msgEl.className = 'msg-box', 4000);
}

function name() {
  const n = inputName.value.trim() || 'Аноним';
  localStorage.setItem('sw_name', n);
  return n;
}

// ── Create Room ──
btnCreate.onclick = async () => {
  btnCreate.disabled = true;
  const password = usePassword.checked ? roomPassword.value.trim() : '';
  
  try {
    const r = await fetch('/api/rooms', { 
      method: 'POST', 
      headers: {'Content-Type': 'application/json'}, 
      body: JSON.stringify({ password }) 
    });
    const d = await r.json();
    if (d.roomId) {
      addToHistory(d.roomId, password);
      goToRoom(d.roomId, password);
    } else msg(d.error || 'Ошибка');
  } catch { msg('Ошибка сети'); }
  btnCreate.disabled = false;
};

// ── Join Room ──
btnJoin.onclick = async () => {
  const code = inputCode.value.trim().toUpperCase();
  if (!code || code.length < 6) { msg('Введите 6-значный код'); return; }
  
  btnJoin.disabled = true;
  try {
    const r = await fetch(`/api/rooms/${code}`);
    const d = await r.json();
    
    if (!r.ok) { msg(d.error || 'Не найдено'); btnJoin.disabled = false; return; }
    
    if (d.hasPassword) {
      // Check if we have saved password
      const savedPw = getHistoryPassword(code);
      if (savedPw) {
        const auth = await fetch(`/api/rooms/${code}/auth`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({ password: savedPw })
        });
        if (auth.ok) { goToRoom(code, savedPw); return; }
      }
      // Show password modal
      pendingRoomCode = code;
      passwordModal.style.display = 'flex';
      enterPassword.focus();
    } else {
      addToHistory(code, '');
      goToRoom(code, '');
    }
  } catch { msg('Ошибка сети'); }
  btnJoin.disabled = false;
};

// ── Password Modal ──
cancelPassword.onclick = () => {
  passwordModal.style.display = 'none';
  pendingRoomCode = null;
  passwordError.className = 'msg-box';
};

submitPassword.onclick = async () => {
  const pw = enterPassword.value.trim();
  if (!pw) return;
  
  try {
    const r = await fetch(`/api/rooms/${pendingRoomCode}/auth`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({ password: pw })
    });
    
    if (r.ok) {
      addToHistory(pendingRoomCode, pw);
      passwordModal.style.display = 'none';
      goToRoom(pendingRoomCode, pw);
    } else {
      passwordError.textContent = 'Неверный пароль';
      passwordError.className = 'msg-box msg-err';
    }
  } catch { 
    passwordError.textContent = 'Ошибка сети';
    passwordError.className = 'msg-box msg-err';
  }
};

enterPassword.onkeydown = e => { if (e.key === 'Enter') submitPassword.click(); };

function goToRoom(code, password) {
  const params = new URLSearchParams({
    room: code,
    name: name(),
    avatar: selectedAvatar
  });
  if (password) params.set('pw', btoa(password));
  location.href = `/room.html?${params}`;
}

// ── History ──
function loadHistory() {
  const h = JSON.parse(localStorage.getItem('sw_history') || '[]');
  if (h.length === 0) return;
  
  historySection.style.display = 'block';
  historyList.innerHTML = '';
  
  h.slice(0, 5).forEach(item => {
    const div = document.createElement('div');
    div.className = 'history-item glass-light';
    div.innerHTML = `
      <span class="history-code">${item.code}</span>
      <span class="history-time">${timeAgo(item.ts)}</span>
      ${item.pw ? '<span class="history-lock">🔒</span>' : ''}
    `;
    div.onclick = () => {
      inputCode.value = item.code;
      btnJoin.click();
    };
    historyList.appendChild(div);
  });
}

function addToHistory(code, password) {
  let h = JSON.parse(localStorage.getItem('sw_history') || '[]');
  h = h.filter(i => i.code !== code);
  h.unshift({ code, pw: password ? btoa(password) : '', ts: Date.now() });
  h = h.slice(0, 10);
  localStorage.setItem('sw_history', JSON.stringify(h));
}

function getHistoryPassword(code) {
  const h = JSON.parse(localStorage.getItem('sw_history') || '[]');
  const item = h.find(i => i.code === code);
  if (item && item.pw) {
    try { return atob(item.pw); } catch { return null; }
  }
  return null;
}

function timeAgo(ts) {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'только что';
  if (mins < 60) return `${mins} мин назад`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} ч назад`;
  const days = Math.floor(hours / 24);
  return `${days} дн назад`;
}

inputCode.onkeydown = e => { if (e.key === 'Enter') btnJoin.click(); };
inputName.onkeydown = e => { if (e.key === 'Enter') inputCode.focus(); };
