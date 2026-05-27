/**
 * SyncWatch — Room (All Features)
 */

const $ = id => document.getElementById(id);

// ══════════════════════════════════════════════════════
// DOM
// ══════════════════════════════════════════════════════
const vid = $('vid');
const overlay = $('overlay');
const autoOv = $('autoplay-overlay');
const autoBox = $('autoplay-box');
const readyOverlay = $('ready-overlay');
const countdownOverlay = $('countdown-overlay');
const countdownNumber = $('countdown-number');
const gameOverlay = $('game-overlay');
const shareModal = $('share-modal');
const statsModal = $('stats-modal');
const countdownModal = $('countdown-modal');
const bookmarkModal = $('bookmark-modal');
const emojiPicker = $('emoji-picker');
const roomCodeEl = $('room-code');
const badge = $('badge');
const dot = $('dot');
const statusText = $('status-text');
const userCountEl = $('user-count');
const roleBadge = $('role-badge');
const hostControls = $('host-controls');
const urlInput = $('url-input');
const btnLoad = $('btn-load');
const playerWrap = $('player-wrap');
const playerEmpty = $('player-empty');
const vidBlock = $('vid-block');
const tcEl = $('tc');
const syncStatus = $('sync-status');
const usersRow = $('users-row');
const chatBody = $('chat-body');
const chatIn = $('chat-in');
const btnChat = $('btn-chat');
const toasts = $('toasts');
const reactionsOverlay = $('reactions-overlay');
const drawCanvas = $('draw-canvas');
const ctx = drawCanvas.getContext('2d');
const achievementPopup = $('achievement-popup');
const filtersPanel = $('filters-panel');
const bookmarksBar = $('bookmarks-bar');
const replyBar = $('reply-bar');
const pinnedMsg = $('pinned-msg');
const loopIndicator = $('loop-indicator');
const speedIndicator = $('speed-indicator');
const votingBadge = $('voting-badge');

// ══════════════════════════════════════════════════════
// State
// ══════════════════════════════════════════════════════
const params = new URLSearchParams(location.search);
const ROOM = params.get('room');
const USERNAME = params.get('name') || localStorage.getItem('sw_name') || 'Аноним';
const AVATAR = params.get('avatar') || localStorage.getItem('sw_avatar') || '😀';
const PASSWORD = params.get('pw') ? atob(params.get('pw')) : '';

let isHost = false;
let remoting = false;
let pType = 'none';
let iframe = null;
let serverOffset = 0;
let soundEnabled = localStorage.getItem('sw_sound') !== 'false';
let theaterMode = false;
let chatCollapsed = false;
let playlist = [];
let currentIndex = 0;
let isReady = false;
let playbackRate = 1;
let loopEnabled = false;
let loopStart = null;
let loopEnd = null;
let bookmarks = [];
let replyToMsg = null;
let isSpoiler = false;
let isDrawing = false;
let drawMode = false;
let drawColor = '#a855f7';
let drawSize = 3;
let lastDrawPoint = null;
let votingActive = false;
let votes = {};
let myVote = null;
let currentGame = null;

if (!ROOM) showError('😕', 'Комната не указана', 'Вернитесь на главную.');

roomCodeEl.textContent = ROOM || '---';
document.title = `SyncWatch — ${ROOM}`;

// Theme
const savedTheme = localStorage.getItem('sw_theme') || 'dark';
document.body.dataset.theme = savedTheme;
$('btn-theme').textContent = savedTheme === 'dark' ? '🌙' : '☀️';
$('btn-sound').textContent = soundEnabled ? '🔔' : '🔕';

// Resize canvas
function resizeCanvas() {
  drawCanvas.width = window.innerWidth;
  drawCanvas.height = window.innerHeight;
}
resizeCanvas();
window.addEventListener('resize', resizeCanvas);

// ══════════════════════════════════════════════════════
// Socket.IO
// ══════════════════════════════════════════════════════
const socket = io({ transports: ['websocket', 'polling'] });

socket.on('connect', () => {
  setStatus(true);
  socket.emit('join-room', { roomId: ROOM, username: USERNAME, avatar: AVATAR, password: PASSWORD });
  calibrateClock();
});

socket.on('disconnect', () => setStatus(false));
socket.io.on('reconnect', () => {
  socket.emit('join-room', { roomId: ROOM, username: USERNAME, avatar: AVATAR, password: PASSWORD });
  calibrateClock();
});

socket.on('need-password', () => showError('🔒', 'Требуется пароль', 'Вернитесь на главную.'));
socket.on('you-muted', () => toast('🔇 Вы заглушены хостом'));
socket.on('you-unmuted', () => toast('🔊 Вам вернули голос'));
socket.on('you-kicked', () => showError('🚫', 'Вы исключены', 'Хост удалил вас из комнаты.'));
socket.on('chat-error', (msg) => toast(`❌ ${msg}`));

function calibrateClock() {
  const t0 = Date.now();
  socket.emit('ping-req', (serverNow) => {
    const rtt = Date.now() - t0;
    serverOffset = Date.now() - (serverNow + rtt / 2);
  });
}

function toLocal(serverTime) { return serverTime + serverOffset; }

// ══════════════════════════════════════════════════════
// Room State
// ══════════════════════════════════════════════════════
socket.on('room-state', (s) => {
  setRole(s.isHost);
  updateUsers(s.users);
  
  playlist = s.playlist || [];
  currentIndex = s.currentIndex || 0;
  votes = s.votes || {};
  votingActive = s.votingActive;
  renderPlaylist();
  
  playbackRate = s.playbackRate || 1;
  vid.playbackRate = playbackRate;
  updateSpeedIndicator();
  
  loopEnabled = s.loopEnabled;
  loopStart = s.loopStart;
  loopEnd = s.loopEnd;
  updateLoopIndicator();
  
  bookmarks = s.bookmarks || [];
  renderBookmarks();

  if (s.videoUrl) {
    urlInput.value = s.videoUrl;
    loadMedia(s.videoUrl, s.currentTime, s.isPlaying);
  }

  if (s.messages) {
    chatBody.innerHTML = '';
    s.messages.forEach(m => addChatMsg(m, false));
    scrollChat();
  }
  
  if (s.pinnedMessage) {
    showPinnedMessage(s.pinnedMessage);
  }
  
  if (s.readyCheck) showReadyCheck(s.readyUsers?.length || 0, s.users?.length || 0);
  if (s.countdown > 0) showCountdown(s.countdown);
  if (s.currentGame) handleGameStart(s.currentGame);
  
  votingBadge.style.display = votingActive ? 'inline' : 'none';
});

socket.on('you-are-host', () => { setRole(true); toast('👑 Вы хост'); playSound('join'); });
socket.on('users', ({ users }) => updateUsers(users));

// ══════════════════════════════════════════════════════
// Video Sync
// ══════════════════════════════════════════════════════
socket.on('load-video', ({ url }) => { urlInput.value = url; loadMedia(url, 0, false); });

socket.on('do-play', ({ currentTime, serverTime }) => {
  if (pType !== 'html5' || isHost) return;
  const elapsed = (Date.now() - toLocal(serverTime)) / 1000 * playbackRate;
  remoting = true;
  vid.currentTime = currentTime + Math.max(0, elapsed);
  tryPlay();
});

socket.on('do-pause', ({ currentTime }) => {
  if (pType !== 'html5' || isHost) return;
  remoting = true; vid.pause(); vid.currentTime = currentTime;
  setTimeout(() => remoting = false, 300);
});

socket.on('do-seek', ({ currentTime, serverTime, isPlaying }) => {
  if (pType !== 'html5' || isHost) return;
  const elapsed = isPlaying ? (Date.now() - toLocal(serverTime)) / 1000 * playbackRate : 0;
  remoting = true; vid.currentTime = currentTime + Math.max(0, elapsed);
  setTimeout(() => remoting = false, 300);
});

socket.on('sync-tick', ({ currentTime, isPlaying, serverTime, playbackRate: rate }) => {
  if (pType !== 'html5' || isHost) return;
  
  if (rate && rate !== playbackRate) {
    playbackRate = rate;
    vid.playbackRate = rate;
    updateSpeedIndicator();
  }
  
  const elapsed = isPlaying ? (Date.now() - toLocal(serverTime)) / 1000 * playbackRate : 0;
  const target = currentTime + Math.max(0, elapsed);
  const diff = Math.abs(vid.currentTime - target);

  if (diff < 0.3) { syncStatus.textContent = '● Синхронизировано'; syncStatus.className = 'sync-dot sync-ok'; }
  else { syncStatus.textContent = `● Δ ${diff.toFixed(1)}с`; syncStatus.className = 'sync-dot sync-bad'; }

  if (diff > 0.3) { remoting = true; vid.currentTime = target; setTimeout(() => remoting = false, 300); }

  if (isPlaying && vid.paused) { remoting = true; tryPlay(); }
  else if (!isPlaying && !vid.paused) { remoting = true; vid.pause(); setTimeout(() => remoting = false, 300); }
});

socket.on('playback-rate-changed', ({ rate }) => {
  playbackRate = rate; vid.playbackRate = rate; updateSpeedIndicator();
  toast(`⏩ Скорость: ${rate}x`);
});

socket.on('loop-changed', ({ start, end, enabled }) => {
  loopStart = start; loopEnd = end; loopEnabled = enabled;
  updateLoopIndicator();
  if (enabled) toast(`🔁 Loop: ${dur(start)} — ${dur(end)}`);
});

// ══════════════════════════════════════════════════════
// Reactions
// ══════════════════════════════════════════════════════
socket.on('reaction', ({ emoji }) => { spawnReaction(emoji); playSound('reaction'); });

document.querySelectorAll('.reaction-btn').forEach(btn => {
  btn.onclick = () => {
    socket.emit('reaction', { emoji: btn.dataset.emoji });
    spawnReaction(btn.dataset.emoji);
  };
});

function spawnReaction(emoji) {
  const el = document.createElement('div');
  el.className = 'flying-reaction';
  el.textContent = emoji;
  el.style.left = (20 + Math.random() * 60) + '%';
  el.style.animationDuration = (2 + Math.random()) + 's';
  reactionsOverlay.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

// ══════════════════════════════════════════════════════
// Chat
// ══════════════════════════════════════════════════════
socket.on('chat-new', m => { addChatMsg(m, true); scrollChat(); });
socket.on('message-pinned', m => showPinnedMessage(m));
socket.on('message-unpinned', () => pinnedMsg.style.display = 'none');

$('btn-chat').onclick = sendMsg;
chatIn.onkeydown = e => { if (e.key === 'Enter') sendMsg(); };

function sendMsg() {
  const t = chatIn.value.trim();
  if (!t) return;
  
  // Check if it's a timestamp
  const isTimestamp = /^\d{1,2}:\d{2}(:\d{2})?$/.test(t);
  
  socket.emit('chat-msg', { 
    text: t, 
    replyTo: replyToMsg, 
    isTimestamp, 
    isSpoiler 
  });
  
  chatIn.value = '';
  replyToMsg = null;
  replyBar.style.display = 'none';
  isSpoiler = false;
  $('btn-spoiler').classList.remove('active');
}

function addChatMsg(m, notify) {
  const d = document.createElement('div');
  
  if (m.type === 'system') {
    d.className = 'c-sys';
    d.textContent = m.text;
  } else if (m.type === 'screenshot') {
    d.className = 'c-msg c-screenshot';
    d.innerHTML = `
      <span class="c-avatar">${m.avatar}</span>
      <span class="c-name">${esc(m.username)}</span>
      <img src="${m.dataUrl}" class="c-img" onclick="this.classList.toggle('expanded')">
      ${m.caption ? `<span class="c-caption">${esc(m.caption)}</span>` : ''}
    `;
  } else {
    d.className = 'c-msg';
    d.dataset.id = m.id;
    d.dataset.oderId = m.oderId;
    
    let text = esc(m.text);
    
    // Make timestamps clickable
    if (m.isTimestamp) {
      const seconds = parseTimestamp(m.text);
      text = `<span class="c-timestamp" data-time="${seconds}">${m.text}</span>`;
    }
    
    // Spoiler
    if (m.isSpoiler) {
      text = `<span class="c-spoiler" onclick="this.classList.add('revealed')">${text}</span>`;
    }
    
    let replyHtml = '';
    if (m.replyTo) {
      replyHtml = `<div class="c-reply">↩️ ${esc(m.replyTo.username)}: ${esc(m.replyTo.text?.slice(0, 30))}...</div>`;
    }
    
    d.innerHTML = `
      ${replyHtml}
      <span class="c-avatar">${m.avatar || '😀'}</span>
      <span class="c-name">${esc(m.username)}</span>
      <span class="c-text">${text}</span>
      <span class="c-time">${timeStr(m.ts)}</span>
      <div class="c-actions">
        <button class="c-action" onclick="replyTo('${m.id}', '${esc(m.username)}', '${esc(m.text?.slice(0, 30))}')">↩️</button>
        ${isHost ? `<button class="c-action" onclick="pinMsg('${m.id}')">📌</button>` : ''}
      </div>
    `;
    
    if (notify) playSound('msg');
  }
  
  chatBody.appendChild(d);
  
  // Click on timestamp
  d.querySelectorAll('.c-timestamp').forEach(ts => {
    ts.onclick = () => {
      if (isHost) socket.emit('goto-timestamp', { time: parseFloat(ts.dataset.time) });
    };
  });
}

function scrollChat() { chatBody.scrollTop = chatBody.scrollHeight; }

window.replyTo = (id, name, text) => {
  replyToMsg = { id, username: name, text };
  $('reply-to-name').textContent = name;
  replyBar.style.display = 'flex';
  chatIn.focus();
};

$('cancel-reply').onclick = () => {
  replyToMsg = null;
  replyBar.style.display = 'none';
};

window.pinMsg = (id) => socket.emit('pin-message', { messageId: id });

function showPinnedMessage(m) {
  pinnedMsg.style.display = 'flex';
  $('pinned-text').textContent = `${m.username}: ${m.text}`;
}

$('unpin-btn').onclick = () => socket.emit('unpin-message');

// Spoiler toggle
$('btn-spoiler').onclick = () => {
  isSpoiler = !isSpoiler;
  $('btn-spoiler').classList.toggle('active', isSpoiler);
};

// Timestamp button
$('btn-timestamp').onclick = () => {
  if (pType === 'html5') {
    chatIn.value = dur(vid.currentTime);
  }
};

// Emoji picker
$('btn-emoji').onclick = () => {
  emojiPicker.style.display = emojiPicker.style.display === 'none' ? 'block' : 'none';
};

emojiPicker.querySelectorAll('span').forEach(e => {
  e.onclick = () => {
    chatIn.value += e.textContent;
    emojiPicker.style.display = 'none';
    chatIn.focus();
  };
});

document.addEventListener('click', (e) => {
  if (!emojiPicker.contains(e.target) && e.target.id !== 'btn-emoji') {
    emojiPicker.style.display = 'none';
  }
});

// ══════════════════════════════════════════════════════
// Playlist & Voting
// ══════════════════════════════════════════════════════
socket.on('playlist-update', ({ playlist: pl, currentIndex: ci, votes: v }) => {
  playlist = pl; currentIndex = ci; votes = v || {};
  renderPlaylist();
});

socket.on('votes-update', ({ votes: v }) => { votes = v; renderPlaylist(); });
socket.on('voting-started', () => { votingActive = true; votingBadge.style.display = 'inline'; toast('🗳️ Голосование началось!'); renderPlaylist(); });
socket.on('voting-ended', ({ winnerId, votes: v }) => {
  votingActive = false; votingBadge.style.display = 'none';
  toast(`🏆 Победило видео с ${v} голосами`);
  renderPlaylist();
});

$('btn-playlist-toggle').onclick = () => { 
  $('playlist-panel').style.display = $('playlist-panel').style.display === 'none' ? 'block' : 'none'; 
};
$('btn-playlist-close').onclick = () => $('playlist-panel').style.display = 'none';

$('btn-playlist-add').onclick = () => {
  const url = $('playlist-url').value.trim();
  if (!url) return;
  socket.emit('playlist-add', { url, title: $('playlist-title').value.trim() });
  $('playlist-url').value = ''; $('playlist-title').value = '';
};

$('btn-voting').onclick = () => {
  if (votingActive) socket.emit('end-voting');
  else socket.emit('start-voting');
};

function renderPlaylist() {
  const items = $('playlist-items');
  items.innerHTML = '';
  
  playlist.forEach((item, i) => {
    const voteCount = votes[item.id] || 0;
    const isVoted = myVote === item.id;
    const div = document.createElement('div');
    div.className = 'playlist-item' + (i === currentIndex ? ' active' : '');
    div.innerHTML = `
      <span class="pl-num">${i + 1}</span>
      <span class="pl-title">${esc(item.title)}</span>
      ${votingActive ? `<button class="pl-vote ${isVoted ? 'voted' : ''}" data-id="${item.id}">👍 ${voteCount}</button>` : ''}
      ${isHost ? `<button class="pl-play" data-idx="${i}">▶</button><button class="pl-remove" data-id="${item.id}">✕</button>` : ''}
    `;
    items.appendChild(div);
  });
  
  items.querySelectorAll('.pl-play').forEach(btn => {
    btn.onclick = () => socket.emit('playlist-play', { index: parseInt(btn.dataset.idx) });
  });
  items.querySelectorAll('.pl-remove').forEach(btn => {
    btn.onclick = () => socket.emit('playlist-remove', { id: btn.dataset.id });
  });
  items.querySelectorAll('.pl-vote').forEach(btn => {
    btn.onclick = () => {
      myVote = btn.dataset.id;
      socket.emit('vote', { itemId: btn.dataset.id });
    };
  });
}

// ══════════════════════════════════════════════════════
// Ready Check
// ══════════════════════════════════════════════════════
socket.on('ready-check-started', () => { isReady = false; showReadyCheck(0, 0); playSound('countdown'); });
socket.on('ready-update', ({ readyUsers, total }) => { $('ready-count').textContent = readyUsers.length; $('ready-total').textContent = total; });
socket.on('all-ready', () => { readyOverlay.style.display = 'none'; toast('✅ Все готовы!'); });
socket.on('ready-check-cancelled', () => readyOverlay.style.display = 'none');

$('btn-ready-check').onclick = () => socket.emit('start-ready-check');
$('btn-ready').onclick = () => { if (isReady) return; isReady = true; socket.emit('user-ready'); $('btn-ready').textContent = '✓ Готов!'; $('btn-ready').disabled = true; };

function showReadyCheck(ready, total) {
  readyOverlay.style.display = 'flex';
  $('ready-count').textContent = ready;
  $('ready-total').textContent = total;
  $('btn-ready').disabled = false;
  $('btn-ready').textContent = '✓ Готов!';
}

// ══════════════════════════════════════════════════════
// Countdown
// ══════════════════════════════════════════════════════
socket.on('countdown-tick', ({ seconds }) => {
  if (seconds > 0) { showCountdown(seconds); playSound('countdown'); }
  else countdownOverlay.style.display = 'none';
});
socket.on('countdown-cancelled', () => countdownOverlay.style.display = 'none');

$('btn-countdown').onclick = () => countdownModal.style.display = 'flex';
countdownModal.querySelectorAll('[data-sec]').forEach(btn => {
  btn.onclick = () => { socket.emit('start-countdown', { seconds: parseInt(btn.dataset.sec) }); countdownModal.style.display = 'none'; };
});
$('cancel-countdown-modal').onclick = () => countdownModal.style.display = 'none';

function showCountdown(sec) {
  countdownOverlay.style.display = 'flex';
  countdownNumber.textContent = sec;
  countdownNumber.classList.remove('pulse');
  void countdownNumber.offsetWidth;
  countdownNumber.classList.add('pulse');
}

// ══════════════════════════════════════════════════════
// Mini-games
// ══════════════════════════════════════════════════════
socket.on('game-started', ({ type }) => handleGameStart(type));
socket.on('game-update', ({ guesses }) => {
  if (currentGame === 'guess-frame') {
    $('game-content').innerHTML = `<p>Ответов: ${guesses}</p><input type="text" id="game-guess" placeholder="Что будет дальше?"><button class="btn-glow btn-sm" id="submit-guess">Отправить</button>`;
    $('submit-guess').onclick = () => {
      socket.emit('game-guess', { guess: $('game-guess').value });
      $('game-content').innerHTML = '<p>✅ Ответ принят!</p>';
    };
  }
});
socket.on('game-ended', () => {
  gameOverlay.style.display = 'none';
  currentGame = null;
  toast('🎮 Игра окончена');
});

$('btn-game').onclick = () => {
  if (currentGame) {
    socket.emit('end-game');
  } else {
    socket.emit('start-game', { type: 'guess-frame' });
  }
};

function handleGameStart(type) {
  currentGame = type;
  $('game-title').textContent = type === 'guess-frame' ? '🎮 Угадай что дальше!' : '🎮 Игра';
  $('game-content').innerHTML = '<p>Ждём вопрос от хоста...</p>';
  if (!isHost) gameOverlay.style.display = 'flex';
}

$('close-game').onclick = () => gameOverlay.style.display = 'none';

// ══════════════════════════════════════════════════════
// Bookmarks
// ══════════════════════════════════════════════════════
socket.on('bookmarks-update', ({ bookmarks: bm }) => { bookmarks = bm; renderBookmarks(); });

$('btn-add-bookmark').onclick = () => {
  bookmarkModal.style.display = 'flex';
  $('bookmark-label').value = '';
};
$('cancel-bookmark').onclick = () => bookmarkModal.style.display = 'none';
$('save-bookmark').onclick = () => {
  socket.emit('add-bookmark', { time: vid.currentTime, label: $('bookmark-label').value });
  bookmarkModal.style.display = 'none';
};

function renderBookmarks() {
  if (bookmarks.length === 0) { bookmarksBar.style.display = 'none'; return; }
  bookmarksBar.style.display = 'flex';
  const list = $('bm-list');
  list.innerHTML = '';
  bookmarks.forEach(bm => {
    const btn = document.createElement('button');
    btn.className = 'bm-item';
    btn.textContent = `${dur(bm.time)} ${bm.label}`;
    btn.onclick = () => { if (isHost) socket.emit('host-seek', { currentTime: bm.time }); };
    list.appendChild(btn);
  });
}

// ══════════════════════════════════════════════════════
// Loop A-B
// ══════════════════════════════════════════════════════
$('btn-loop').onclick = () => {
  if (!loopEnabled) {
    loopStart = vid.currentTime;
    toast(`🔁 A: ${dur(loopStart)} — нажми ещё раз для B`);
  } else if (loopEnd === null) {
    loopEnd = vid.currentTime;
    socket.emit('set-loop', { start: loopStart, end: loopEnd, enabled: true });
  } else {
    socket.emit('set-loop', { start: null, end: null, enabled: false });
    loopEnabled = false; loopStart = null; loopEnd = null;
  }
};

function updateLoopIndicator() {
  loopIndicator.style.display = loopEnabled ? 'block' : 'none';
}

// Check loop during playback
vid.addEventListener('timeupdate', () => {
  if (loopEnabled && loopEnd && vid.currentTime >= loopEnd) {
    vid.currentTime = loopStart;
  }
  updateTC();
});

// ══════════════════════════════════════════════════════
// Speed
// ══════════════════════════════════════════════════════
$('speed-select').onchange = (e) => {
  if (!isHost) return;
  socket.emit('set-playback-rate', { rate: parseFloat(e.target.value) });
};

function updateSpeedIndicator() {
  if (playbackRate !== 1) {
    speedIndicator.style.display = 'inline';
    speedIndicator.textContent = `${playbackRate}x`;
  } else {
    speedIndicator.style.display = 'none';
  }
  $('speed-select').value = playbackRate;
}

// ══════════════════════════════════════════════════════
// Filters
// ══════════════════════════════════════════════════════
$('btn-filters').onclick = () => {
  filtersPanel.style.display = filtersPanel.style.display === 'none' ? 'block' : 'none';
};

function applyFilters() {
  const b = $('filter-brightness').value;
  const c = $('filter-contrast').value;
  const s = $('filter-saturate').value;
  vid.style.filter = `brightness(${b}%) contrast(${c}%) saturate(${s}%)`;
}

$('filter-brightness').oninput = applyFilters;
$('filter-contrast').oninput = applyFilters;
$('filter-saturate').oninput = applyFilters;

filtersPanel.querySelectorAll('[data-filter]').forEach(btn => {
  btn.onclick = () => {
    const f = btn.dataset.filter;
    if (f === 'none') {
      vid.style.filter = ''; 
      $('filter-brightness').value = 100;
      $('filter-contrast').value = 100;
      $('filter-saturate').value = 100;
    }
    else if (f === 'grayscale') vid.style.filter = 'grayscale(100%)';
    else if (f === 'sepia') vid.style.filter = 'sepia(100%)';
    else if (f === 'invert') vid.style.filter = 'invert(100%)';
  };
});

// ══════════════════════════════════════════════════════
// Drawing
// ══════════════════════════════════════════════════════
socket.on('draw', (d) => drawLine(d.points, d.color, d.size));
socket.on('drawings-cleared', () => ctx.clearRect(0, 0, drawCanvas.width, drawCanvas.height));

$('btn-draw').onclick = () => {
  drawMode = !drawMode;
  drawCanvas.style.pointerEvents = drawMode ? 'auto' : 'none';
  $('btn-draw').classList.toggle('active', drawMode);
  if (drawMode) toast('✏️ Режим рисования — рисуй мышкой!');
};

drawCanvas.addEventListener('mousedown', (e) => { isDrawing = true; lastDrawPoint = { x: e.clientX, y: e.clientY }; });
drawCanvas.addEventListener('mouseup', () => isDrawing = false);
drawCanvas.addEventListener('mouseleave', () => isDrawing = false);
drawCanvas.addEventListener('mousemove', (e) => {
  if (!isDrawing || !drawMode) return;
  const points = [lastDrawPoint.x, lastDrawPoint.y, e.clientX, e.clientY];
  drawLine(points, drawColor, drawSize);
  socket.emit('draw', { points, color: drawColor, size: drawSize });
  lastDrawPoint = { x: e.clientX, y: e.clientY };
});

function drawLine(points, color, size) {
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = size;
  ctx.lineCap = 'round';
  ctx.moveTo(points[0], points[1]);
  ctx.lineTo(points[2], points[3]);
  ctx.stroke();
}

// ══════════════════════════════════════════════════════
// Screenshot
// ══════════════════════════════════════════════════════
$('btn-screenshot').onclick = () => {
  if (pType !== 'html5') { toast('📸 Только для прямых видео'); return; }
  
  const canvas = document.createElement('canvas');
  canvas.width = vid.videoWidth;
  canvas.height = vid.videoHeight;
  canvas.getContext('2d').drawImage(vid, 0, 0);
  
  const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
  const caption = prompt('Подпись к скриншоту (опционально):') || '';
  
  socket.emit('share-screenshot', { dataUrl, caption });
  toast('📸 Скриншот отправлен в чат');
};

// ══════════════════════════════════════════════════════
// Share
// ══════════════════════════════════════════════════════
$('btn-share').onclick = () => {
  const url = `${location.origin}/room.html?room=${ROOM}`;
  const text = `Смотрим видео вместе в SyncWatch! Заходи: ${url}`;
  
  $('share-tg').href = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
  $('share-wa').href = `https://wa.me/?text=${encodeURIComponent(text)}`;
  $('share-vk').href = `https://vk.com/share.php?url=${encodeURIComponent(url)}&title=${encodeURIComponent('SyncWatch')}`;
  
  if (typeof QRCode !== 'undefined') {
    $('qr-code').innerHTML = '';
    QRCode.toCanvas($('qr-code'), url, { width: 150, margin: 2, color: { dark: '#a855f7', light: '#0a0a14' } });
  }
  
  shareModal.style.display = 'flex';
};

$('share-copy').onclick = () => {
  navigator.clipboard.writeText(`${location.origin}/room.html?room=${ROOM}`);
  toast('📋 Скопировано!');
};

$('close-share').onclick = () => shareModal.style.display = 'none';

// ══════════════════════════════════════════════════════
// Stats
// ══════════════════════════════════════════════════════
$('btn-stats').onclick = () => {
  socket.emit('get-stats', (stats) => {
    if (!stats) return;
    const uptime = Math.floor((Date.now() - stats.createdAt) / 60000);
    $('stats-content').innerHTML = `
      <div class="stat-item"><span>⏱ Время</span><span>${uptime} мин</span></div>
      <div class="stat-item"><span>👁 Просмотры</span><span>${stats.totalViews}</span></div>
      <div class="stat-item"><span>👥 Пик</span><span>${stats.peakUsers}</span></div>
      <div class="stat-item"><span>🎬 Видео</span><span>${stats.videosWatched}</span></div>
      <div class="stat-item"><span>🎭 Реакции</span><span>${stats.totalReactions}</span></div>
      <div class="stat-item"><span>💬 Сообщения</span><span>${stats.totalMessages}</span></div>
    `;
    
    // Mini chart
    if (stats.viewerHistory?.length > 1) {
      const canvas = $('stats-chart');
      const ctx2 = canvas.getContext('2d');
      ctx2.clearRect(0, 0, 280, 120);
      ctx2.strokeStyle = '#a855f7';
      ctx2.lineWidth = 2;
      ctx2.beginPath();
      const max = Math.max(...stats.viewerHistory.map(h => h.count), 1);
      stats.viewerHistory.forEach((h, i) => {
        const x = (i / (stats.viewerHistory.length - 1)) * 280;
        const y = 120 - (h.count / max) * 100;
        if (i === 0) ctx2.moveTo(x, y);
        else ctx2.lineTo(x, y);
      });
      ctx2.stroke();
    }
    
    statsModal.style.display = 'flex';
  });
};

$('export-chat').onclick = () => {
  socket.emit('export-chat', (text) => {
    const blob = new Blob([text], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `syncwatch-chat-${ROOM}.txt`;
    a.click();
    toast('💾 Чат экспортирован');
  });
};

$('close-stats').onclick = () => statsModal.style.display = 'none';

// ══════════════════════════════════════════════════════
// Achievement
// ══════════════════════════════════════════════════════
socket.on('achievement', (ach) => {
  $('ach-icon').textContent = ach.icon;
  $('ach-title').textContent = ach.name;
  $('ach-desc').textContent = ach.desc;
  achievementPopup.style.display = 'flex';
  playSound('join');
  setTimeout(() => achievementPopup.style.display = 'none', 4000);
});

// ══════════════════════════════════════════════════════
// Video Events
// ══════════════════════════════════════════════════════
vid.addEventListener('play', () => { if (isHost && !remoting) socket.emit('host-play', { currentTime: vid.currentTime }); });
vid.addEventListener('pause', () => { if (isHost && !remoting && !vid.ended) socket.emit('host-pause', { currentTime: vid.currentTime }); });
vid.addEventListener('seeked', () => { if (isHost && !remoting) socket.emit('host-seek', { currentTime: vid.currentTime }); });
vid.addEventListener('ended', () => { if (isHost) socket.emit('video-ended'); });

setInterval(() => {
  if (isHost && pType === 'html5' && vid.readyState >= 2) {
    socket.emit('host-heartbeat', { currentTime: vid.currentTime });
  }
}, 500);

// ══════════════════════════════════════════════════════
// Load Video
// ══════════════════════════════════════════════════════
btnLoad.onclick = () => { if (!isHost) return; const u = urlInput.value.trim(); if (u) socket.emit('set-video', { url: u }); };
urlInput.onkeydown = e => { if (e.key === 'Enter') btnLoad.click(); };

function loadMedia(url, ct, play) {
  const src = detectSource(url);
  if (src.embed) loadIframe(src.embed);
  else loadHTML5(url, ct, play);
}

function loadHTML5(url, ct, play) {
  pType = 'html5';
  killIframe();
  vid.style.display = 'block';
  playerEmpty.style.display = 'none';
  vid.controls = isHost;
  vidBlock.style.display = isHost ? 'none' : 'block';
  vid.playbackRate = playbackRate;
  remoting = true;
  vid.src = url;
  vid.load();
  vid.onloadeddata = () => { vid.currentTime = ct || 0; if (play) tryPlay(); else remoting = false; };
  vid.onerror = () => { remoting = false; toast('❌ Ошибка загрузки'); };
}

function tryPlay() {
  vid.play().then(() => { remoting = false; autoOv.style.display = 'none'; }).catch(() => { remoting = false; autoOv.style.display = 'flex'; });
}

autoBox.onclick = () => {
  autoOv.style.display = 'none';
  vid.play().catch(() => {});
  socket.emit('request-time', (data) => {
    if (!data) return;
    const elapsed = data.isPlaying ? (Date.now() - toLocal(data.serverTime)) / 1000 * data.playbackRate : 0;
    vid.currentTime = data.currentTime + Math.max(0, elapsed);
    if (data.isPlaying) vid.play().catch(() => {});
  });
};

function loadIframe(src) {
  pType = 'iframe'; vid.style.display = 'none'; playerEmpty.style.display = 'none'; vidBlock.style.display = 'none'; killIframe();
  const f = document.createElement('iframe');
  f.allow = 'autoplay; encrypted-media; fullscreen'; f.allowFullscreen = true;
  f.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;border:none;border-radius:12px;';
  f.src = src;
  playerWrap.style.paddingBottom = '56.25%';
  playerWrap.appendChild(f);
  iframe = f;
  syncStatus.textContent = '● iframe'; syncStatus.className = 'sync-dot';
}

function killIframe() { if (iframe) { iframe.remove(); iframe = null; } playerWrap.style.paddingBottom = ''; }

function detectSource(url) {
  let m;
  m = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|v\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/); if (m) return { embed: `https://www.youtube.com/embed/${m[1]}?autoplay=1&rel=0` };
  m = url.match(/(?:vimeo\.com\/|player\.vimeo\.com\/video\/)(\d+)/); if (m) return { embed: `https://player.vimeo.com/video/${m[1]}?autoplay=1` };
  m = url.match(/twitch\.tv\/(?:videos\/)?([a-zA-Z0-9_]+)/); if (m) return { embed: `https://player.twitch.tv/?channel=${m[1]}&parent=${location.hostname}&autoplay=true` };
  m = url.match(/rutube\.ru\/(?:video|play\/embed)\/([a-f0-9]+)/); if (m) return { embed: `https://rutube.ru/play/embed/${m[1]}` };
  m = url.match(/tiktok\.com\/@[\w.-]+\/video\/(\d+)/); if (m) return { embed: `https://www.tiktok.com/embed/v2/${m[1]}` };
  m = url.match(/vk\.com\/video(-?\d+)_(\d+)/); if (m) return { embed: `https://vk.com/video_ext.php?oid=${m[1]}&id=${m[2]}&autoplay=1` };
  m = url.match(/dailymotion\.com\/video\/([a-zA-Z0-9]+)/); if (m) return { embed: `https://www.dailymotion.com/embed/video/${m[1]}?autoplay=1` };
  m = url.match(/coub\.com\/view\/([a-zA-Z0-9]+)/); if (m) return { embed: `https://coub.com/embed/${m[1]}?autostart=true` };
  m = url.match(/ok\.ru\/video\/(\d+)/); if (m) return { embed: `https://ok.ru/videoembed/${m[1]}` };
  return {};
}

// ══════════════════════════════════════════════════════
// UI Helpers
// ══════════════════════════════════════════════════════
badge.onclick = () => { navigator.clipboard.writeText(`${location.origin}/room.html?room=${ROOM}`).then(() => toast('📋 Скопировано')); };

function setStatus(ok) { dot.className = ok ? 'dot on' : 'dot off'; statusText.textContent = ok ? 'Online' : 'Offline'; }

function setRole(host) {
  isHost = host;
  roleBadge.textContent = host ? '👑 Хост' : '👁️ Зритель';
  roleBadge.className = 'top-role ' + (host ? 'role-host' : 'role-viewer');
  hostControls.style.display = host ? 'block' : 'none';
  if (pType === 'html5') { vid.controls = host; vidBlock.style.display = host ? 'none' : 'block'; }
  if (host) { syncStatus.textContent = '● Хост'; syncStatus.className = 'sync-dot sync-ok'; }
  renderPlaylist();
}

function updateUsers(users) {
  if (!users) return;
  userCountEl.textContent = users.length;
  usersRow.innerHTML = '';
  users.forEach(u => {
    const s = document.createElement('span');
    s.className = 'u-tag' + (u.isHost ? ' u-host' : '') + (u.muted ? ' u-muted' : '');
    s.innerHTML = `<span class="u-avatar">${u.avatar}</span>${u.isHost ? '👑 ' : ''}${esc(u.username)}${u.muted ? ' 🔇' : ''}`;
    if (isHost && u.id !== socket.id) {
      s.innerHTML += `<button class="u-action" onclick="kickUser('${u.id}')">✕</button>`;
      if (!u.muted) s.innerHTML += `<button class="u-action" onclick="muteUser('${u.id}')">🔇</button>`;
      else s.innerHTML += `<button class="u-action" onclick="unmuteUser('${u.id}')">🔊</button>`;
    }
    usersRow.appendChild(s);
  });
}

window.kickUser = (id) => socket.emit('kick-user', { oderId: id });
window.muteUser = (id) => socket.emit('mute-user', { oderId: id });
window.unmuteUser = (id) => socket.emit('unmute-user', { oderId: id });

function updateTC() { if (pType === 'html5') tcEl.textContent = `${dur(vid.currentTime)} / ${dur(vid.duration || 0)}`; }

function dur(s) {
  if (!s || isNaN(s)) return '00:00';
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60);
  return h ? `${h}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}` : `${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
}

function parseTimestamp(str) {
  const parts = str.split(':').map(Number).reverse();
  return (parts[0] || 0) + (parts[1] || 0) * 60 + (parts[2] || 0) * 3600;
}

function showError(icon, title, text) { $('ov-icon').textContent = icon; $('ov-title').textContent = title; $('ov-text').textContent = text; overlay.style.display = 'flex'; $('room-content').style.display = 'none'; }

function toast(t) { const d = document.createElement('div'); d.className = 'toast-item'; d.textContent = t; toasts.appendChild(d); setTimeout(() => { d.style.opacity = '0'; d.style.transform = 'translateX(60px)'; setTimeout(() => d.remove(), 300); }, 3000); }

function esc(t) { const d = document.createElement('div'); d.textContent = t; return d.innerHTML; }
function timeStr(ts) { return new Date(ts).toLocaleTimeString('ru', { hour:'2-digit', minute:'2-digit' }); }

function playSound(type) {
  if (!soundEnabled) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination); gain.gain.value = 0.08;
    if (type === 'msg') osc.frequency.value = 800;
    else if (type === 'join') osc.frequency.value = 600;
    else if (type === 'reaction') osc.frequency.value = 1000;
    else osc.frequency.value = 440;
    osc.start(); osc.stop(ctx.currentTime + 0.08);
  } catch {}
}

// Theater & PiP
$('btn-theater').onclick = () => { theaterMode = !theaterMode; document.body.classList.toggle('theater-mode', theaterMode); };
$('btn-pip').onclick = async () => {
  if (pType !== 'html5') return toast('PiP только для прямых видео');
  try { if (document.pictureInPictureElement) await document.exitPictureInPicture(); else await vid.requestPictureInPicture(); } catch { toast('PiP не поддерживается'); }
};

// Theme & Sound
$('btn-theme').onclick = () => { const t = document.body.dataset.theme === 'dark' ? 'light' : 'dark'; document.body.dataset.theme = t; localStorage.setItem('sw_theme', t); $('btn-theme').textContent = t === 'dark' ? '🌙' : '☀️'; };
$('btn-sound').onclick = () => { soundEnabled = !soundEnabled; localStorage.setItem('sw_sound', soundEnabled); $('btn-sound').textContent = soundEnabled ? '🔔' : '🔕'; toast(soundEnabled ? '🔔 Звуки вкл' : '🔕 Звуки выкл'); };

// Chat collapse
$('btn-chat-collapse').onclick = () => { chatCollapsed = !chatCollapsed; $('chat-col').classList.toggle('collapsed', chatCollapsed); $('btn-chat-collapse').textContent = chatCollapsed ? '▶' : '◀'; };

// Errors
socket.on('error-msg', m => { if (m.includes('не найдена')) showError('😕', 'Комната не найдена', ''); else showError('❌', 'Ошибка', m); });
