const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  transports: ['websocket', 'polling'],
  pingInterval: 5000,
  pingTimeout: 10000
});

const PORT = process.env.PORT || 3000;
const rooms = new Map();

const AVATARS = ['😀','😎','🤓','🥳','😺','🐶','🦊','🐸','🐵','🦄','🐲','👻','🤖','👽','🎃','🌟','🔥','💎','🎮','🎬','🎵','🚀','⚡','🌈'];

// Достижения
const ACHIEVEMENTS = {
  first_reaction: { id: 'first_reaction', name: 'Первая реакция', icon: '🎭', desc: 'Отправить первую реакцию' },
  reactions_100: { id: 'reactions_100', name: 'Реактор', icon: '💥', desc: '100 реакций' },
  chat_master: { id: 'chat_master', name: 'Болтун', icon: '💬', desc: '50 сообщений' },
  host_10: { id: 'host_10', name: 'Ведущий', icon: '👑', desc: 'Быть хостом 10 раз' },
  watch_1h: { id: 'watch_1h', name: 'Киноман', icon: '🎬', desc: '1 час просмотра' },
  watch_10h: { id: 'watch_10h', name: 'Марафонец', icon: '🏆', desc: '10 часов просмотра' },
  early_bird: { id: 'early_bird', name: 'Ранняя пташка', icon: '🐦', desc: 'Создать комнату' },
  voter: { id: 'voter', name: 'Избиратель', icon: '🗳️', desc: 'Проголосовать 10 раз' }
};

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

// ══════════════════════════════════════════════════════
// API
// ══════════════════════════════════════════════════════

app.post('/api/rooms', (req, res) => {
  const { password } = req.body;
  const roomId = generateId();
  
  rooms.set(roomId, {
    password: password || null,
    users: new Map(),
    
    // Video
    videoUrl: '',
    currentTime: 0,
    isPlaying: false,
    playStartedAt: null,
    playbackRate: 1,
    
    // Host
    hostId: null,
    
    // Chat
    messages: [],
    pinnedMessage: null,
    
    // Playlist & Voting
    playlist: [],
    currentIndex: 0,
    votes: new Map(), // oderId -> Set of socket ids
    votingActive: false,
    
    // Ready check
    readyUsers: new Set(),
    readyCheck: false,
    
    // Countdown
    countdown: 0,
    countdownInterval: null,
    
    // Loop
    loopStart: null,
    loopEnd: null,
    loopEnabled: false,
    
    // Bookmarks
    bookmarks: [],
    
    // Drawing
    drawings: [],
    
    // Stats
    stats: {
      createdAt: Date.now(),
      totalViews: 0,
      peakUsers: 0,
      videosWatched: 0,
      totalReactions: 0,
      totalMessages: 0,
      viewerHistory: [] // { time, count }
    },
    
    // Mini-games
    currentGame: null,
    gameData: null
  });
  
  res.json({ roomId, hasPassword: !!password });
});

app.get('/api/rooms/:id', (req, res) => {
  const room = rooms.get(req.params.id);
  if (!room) return res.status(404).json({ error: 'Комната не найдена' });
  res.json({ roomId: req.params.id, userCount: room.users.size, hasPassword: !!room.password });
});

app.post('/api/rooms/:id/auth', (req, res) => {
  const room = rooms.get(req.params.id);
  if (!room) return res.status(404).json({ error: 'Комната не найдена' });
  if (!room.password) return res.json({ ok: true });
  if (req.body.password === room.password) return res.json({ ok: true });
  res.status(403).json({ error: 'Неверный пароль' });
});

function generateId() {
  let id;
  do { id = crypto.randomBytes(3).toString('hex').toUpperCase(); } while (rooms.has(id));
  return id;
}

function getRoomCurrentTime(room) {
  if (!room.isPlaying || !room.playStartedAt) return room.currentTime;
  return room.currentTime + ((Date.now() - room.playStartedAt) / 1000) * room.playbackRate;
}

// Получить или создать данные пользователя
function getUserData(oderId) {
  let data = global.userData?.get(oderId);
  if (!data) {
    if (!global.userData) global.userData = new Map();
    data = {
      oderId,
      achievements: [],
      stats: { reactions: 0, messages: 0, hostCount: 0, watchTime: 0, votes: 0 },
      watchHistory: []
    };
    global.userData.set(oderId, data);
  }
  return data;
}

// ══════════════════════════════════════════════════════
// Socket.IO
// ══════════════════════════════════════════════════════

io.on('connection', (socket) => {
  socket.oderId = crypto.randomBytes(8).toString('hex'); // Unique user ID for achievements

  socket.on('ping-req', (cb) => { if (typeof cb === 'function') cb(Date.now()); });

  // ── Вход ──
  socket.on('join-room', ({ roomId, username, avatar, password }) => {
    const room = rooms.get(roomId);
    if (!room) { socket.emit('error-msg', 'Комната не найдена'); return; }
    
    if (room.password && room.password !== password) {
      socket.emit('need-password');
      return;
    }

    const name = (username || 'Аноним').slice(0, 20);
    const userAvatar = AVATARS.includes(avatar) ? avatar : AVATARS[Math.floor(Math.random() * AVATARS.length)];
    
    room.users.set(socket.id, { 
      username: name, 
      avatar: userAvatar, 
      joinedAt: Date.now(),
      oderId: socket.oderId,
      muted: false,
      banned: false
    });
    
    socket.join(roomId);
    socket.roomId = roomId;
    socket.username = name;
    socket.avatar = userAvatar;
    
    if (!room.hostId) {
      room.hostId = socket.id;
      // Achievement: early_bird
      grantAchievement(socket, 'early_bird');
    }
    
    // Stats
    room.stats.totalViews++;
    if (room.users.size > room.stats.peakUsers) room.stats.peakUsers = room.users.size;
    room.stats.viewerHistory.push({ time: Date.now(), count: room.users.size });
    if (room.stats.viewerHistory.length > 100) room.stats.viewerHistory.shift();

    const ct = getRoomCurrentTime(room);
    socket.emit('room-state', {
      roomId,
      videoUrl: room.videoUrl,
      currentTime: ct,
      isPlaying: room.isPlaying,
      playbackRate: room.playbackRate,
      serverTime: Date.now(),
      users: usersList(room),
      isHost: socket.id === room.hostId,
      messages: room.messages.slice(-50),
      pinnedMessage: room.pinnedMessage,
      playlist: room.playlist,
      currentIndex: room.currentIndex,
      votes: Object.fromEntries([...room.votes].map(([id, set]) => [id, set.size])),
      votingActive: room.votingActive,
      readyCheck: room.readyCheck,
      readyUsers: Array.from(room.readyUsers),
      countdown: room.countdown,
      loopStart: room.loopStart,
      loopEnd: room.loopEnd,
      loopEnabled: room.loopEnabled,
      bookmarks: room.bookmarks,
      drawings: room.drawings,
      stats: room.stats,
      currentGame: room.currentGame,
      gameData: room.gameData
    });

    broadcastUsers(room, roomId);
    sysMsg(room, roomId, `${userAvatar} ${name} зашёл`);
  });

  // ── Модерация ──
  socket.on('mute-user', ({ oderId }) => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    
    for (let [id, user] of room.users) {
      if (id === oderId) {
        user.muted = true;
        io.to(id).emit('you-muted');
        sysMsg(room, socket.roomId, `🔇 ${user.username} заглушен`);
        break;
      }
    }
    broadcastUsers(room, socket.roomId);
  });

  socket.on('unmute-user', ({ oderId }) => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    
    for (let [id, user] of room.users) {
      if (id === oderId) {
        user.muted = false;
        io.to(id).emit('you-unmuted');
        break;
      }
    }
    broadcastUsers(room, socket.roomId);
  });

  socket.on('kick-user', ({ oderId }) => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    if (oderId === socket.id) return; // Can't kick self
    
    for (let [id, user] of room.users) {
      if (id === oderId) {
        io.to(id).emit('you-kicked');
        sysMsg(room, socket.roomId, `🚫 ${user.username} исключён`);
        break;
      }
    }
  });

  // ── Реакции ──
  socket.on('reaction', ({ emoji }) => {
    const room = rooms.get(socket.roomId);
    if (!room) return;
    const allowed = ['😂','❤️','🔥','👏','😮','😢','🎉','💯','👀','🤯'];
    if (!allowed.includes(emoji)) return;
    
    room.stats.totalReactions++;
    
    socket.to(socket.roomId).emit('reaction', { emoji, username: socket.username });
    
    // Achievements
    const userData = getUserData(socket.oderId);
    userData.stats.reactions++;
    if (userData.stats.reactions === 1) grantAchievement(socket, 'first_reaction');
    if (userData.stats.reactions === 100) grantAchievement(socket, 'reactions_100');
  });

  // ── Чат ──
  socket.on('chat-msg', ({ text, replyTo, isTimestamp, isSpoiler }) => {
    const room = rooms.get(socket.roomId);
    if (!room || !text?.trim()) return;
    
    const user = room.users.get(socket.id);
    if (user?.muted) {
      socket.emit('chat-error', 'Вы заглушены');
      return;
    }
    
    const msg = { 
      id: Date.now().toString() + Math.random(),
      type: 'user', 
      username: socket.username, 
      oderId: socket.id,
      avatar: socket.avatar,
      text: text.trim().slice(0, 500),
      replyTo: replyTo || null,
      isTimestamp: isTimestamp || false,
      isSpoiler: isSpoiler || false,
      ts: Date.now() 
    };
    
    room.messages.push(msg);
    room.stats.totalMessages++;
    if (room.messages.length > 100) room.messages.shift();
    io.to(socket.roomId).emit('chat-new', msg);
    
    // Achievement
    const userData = getUserData(socket.oderId);
    userData.stats.messages++;
    if (userData.stats.messages === 50) grantAchievement(socket, 'chat_master');
  });

  socket.on('pin-message', ({ messageId }) => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    
    const msg = room.messages.find(m => m.id === messageId);
    if (msg) {
      room.pinnedMessage = msg;
      io.to(socket.roomId).emit('message-pinned', msg);
    }
  });

  socket.on('unpin-message', () => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    room.pinnedMessage = null;
    io.to(socket.roomId).emit('message-unpinned');
  });

  // ── Timestamp click (перемотка по клику на таймкод) ──
  socket.on('goto-timestamp', ({ time }) => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    
    room.currentTime = time;
    if (room.isPlaying) room.playStartedAt = Date.now();
    
    io.to(socket.roomId).emit('do-seek', { currentTime: time, serverTime: Date.now(), isPlaying: room.isPlaying });
  });

  // ── Плейлист & Голосование ──
  socket.on('playlist-add', ({ url, title }) => {
    const room = rooms.get(socket.roomId);
    if (!room) return;
    
    const item = {
      id: Date.now().toString(),
      url, title: title || url.slice(0, 50),
      addedBy: socket.username
    };
    room.playlist.push(item);
    room.votes.set(item.id, new Set());
    io.to(socket.roomId).emit('playlist-update', { playlist: room.playlist, currentIndex: room.currentIndex, votes: votesObj(room) });
  });

  socket.on('playlist-remove', ({ id }) => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    room.playlist = room.playlist.filter(p => p.id !== id);
    room.votes.delete(id);
    if (room.currentIndex >= room.playlist.length) room.currentIndex = Math.max(0, room.playlist.length - 1);
    io.to(socket.roomId).emit('playlist-update', { playlist: room.playlist, currentIndex: room.currentIndex, votes: votesObj(room) });
  });

  socket.on('playlist-play', ({ index }) => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    if (index < 0 || index >= room.playlist.length) return;
    
    room.currentIndex = index;
    const item = room.playlist[index];
    room.videoUrl = item.url;
    room.currentTime = 0;
    room.isPlaying = false;
    room.playStartedAt = null;
    room.stats.videosWatched++;
    
    io.to(socket.roomId).emit('load-video', { url: item.url });
    io.to(socket.roomId).emit('playlist-update', { playlist: room.playlist, currentIndex: room.currentIndex, votes: votesObj(room) });
    sysMsg(room, socket.roomId, `▶ ${item.title}`);
  });

  socket.on('vote', ({ itemId }) => {
    const room = rooms.get(socket.roomId);
    if (!room || !room.votingActive) return;
    
    // Remove previous vote
    for (let [id, set] of room.votes) {
      set.delete(socket.id);
    }
    // Add new vote
    if (room.votes.has(itemId)) {
      room.votes.get(itemId).add(socket.id);
    }
    
    io.to(socket.roomId).emit('votes-update', { votes: votesObj(room) });
    
    // Achievement
    const userData = getUserData(socket.oderId);
    userData.stats.votes++;
    if (userData.stats.votes === 10) grantAchievement(socket, 'voter');
  });

  socket.on('start-voting', () => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    room.votingActive = true;
    io.to(socket.roomId).emit('voting-started');
    sysMsg(room, socket.roomId, '🗳️ Голосование началось!');
  });

  socket.on('end-voting', () => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    
    // Find winner
    let maxVotes = 0;
    let winnerId = null;
    for (let [id, set] of room.votes) {
      if (set.size > maxVotes) {
        maxVotes = set.size;
        winnerId = id;
      }
    }
    
    room.votingActive = false;
    io.to(socket.roomId).emit('voting-ended', { winnerId, votes: maxVotes });
    
    if (winnerId) {
      const idx = room.playlist.findIndex(p => p.id === winnerId);
      const item = room.playlist[idx];
      if (item) sysMsg(room, socket.roomId, `🏆 Победило: ${item.title} (${maxVotes} голосов)`);
    }
  });

  // ── Ready Check ──
  socket.on('start-ready-check', () => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    room.readyCheck = true;
    room.readyUsers.clear();
    io.to(socket.roomId).emit('ready-check-started');
    sysMsg(room, socket.roomId, '⏳ Проверка готовности!');
  });

  socket.on('user-ready', () => {
    const room = rooms.get(socket.roomId);
    if (!room || !room.readyCheck) return;
    room.readyUsers.add(socket.id);
    io.to(socket.roomId).emit('ready-update', { readyUsers: Array.from(room.readyUsers), total: room.users.size });
    if (room.readyUsers.size === room.users.size) {
      room.readyCheck = false;
      io.to(socket.roomId).emit('all-ready');
      sysMsg(room, socket.roomId, '✅ Все готовы!');
    }
  });

  socket.on('cancel-ready-check', () => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    room.readyCheck = false;
    room.readyUsers.clear();
    io.to(socket.roomId).emit('ready-check-cancelled');
  });

  // ── Countdown ──
  socket.on('start-countdown', ({ seconds }) => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    if (seconds < 1 || seconds > 60) return;
    
    if (room.countdownInterval) clearInterval(room.countdownInterval);
    room.countdown = seconds;
    io.to(socket.roomId).emit('countdown-tick', { seconds: room.countdown });
    
    room.countdownInterval = setInterval(() => {
      room.countdown--;
      io.to(socket.roomId).emit('countdown-tick', { seconds: room.countdown });
      if (room.countdown <= 0) {
        clearInterval(room.countdownInterval);
        room.countdownInterval = null;
        if (room.videoUrl && !room.isPlaying) {
          room.isPlaying = true;
          room.playStartedAt = Date.now();
          io.to(socket.roomId).emit('do-play', { currentTime: room.currentTime, serverTime: Date.now() });
          sysMsg(room, socket.roomId, '▶ Поехали!');
        }
      }
    }, 1000);
  });

  socket.on('cancel-countdown', () => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    if (room.countdownInterval) clearInterval(room.countdownInterval);
    room.countdown = 0;
    io.to(socket.roomId).emit('countdown-cancelled');
  });

  // ── Video Controls ──
  socket.on('set-video', ({ url }) => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    room.videoUrl = url;
    room.currentTime = 0;
    room.isPlaying = false;
    room.playStartedAt = null;
    room.loopEnabled = false;
    room.stats.videosWatched++;
    io.to(socket.roomId).emit('load-video', { url });
    sysMsg(room, socket.roomId, `🎬 ${socket.username} загрузил видео`);
  });

  socket.on('host-play', ({ currentTime }) => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    room.currentTime = currentTime;
    room.isPlaying = true;
    room.playStartedAt = Date.now();
    socket.to(socket.roomId).emit('do-play', { currentTime, serverTime: Date.now() });
  });

  socket.on('host-pause', ({ currentTime }) => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    room.currentTime = currentTime;
    room.isPlaying = false;
    room.playStartedAt = null;
    socket.to(socket.roomId).emit('do-pause', { currentTime });
  });

  socket.on('host-seek', ({ currentTime }) => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    room.currentTime = currentTime;
    if (room.isPlaying) room.playStartedAt = Date.now();
    socket.to(socket.roomId).emit('do-seek', { currentTime, serverTime: Date.now(), isPlaying: room.isPlaying });
  });

  socket.on('host-heartbeat', ({ currentTime }) => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    room.currentTime = currentTime;
    if (room.isPlaying) room.playStartedAt = Date.now();
    socket.to(socket.roomId).emit('sync-tick', { currentTime, isPlaying: room.isPlaying, serverTime: Date.now(), playbackRate: room.playbackRate });
  });

  socket.on('video-ended', () => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    if (room.playlist.length > room.currentIndex + 1) {
      setTimeout(() => playNext(room, socket.roomId), 1500);
    }
  });

  socket.on('request-time', (cb) => {
    const room = rooms.get(socket.roomId);
    if (!room) return;
    if (typeof cb === 'function') cb({ currentTime: getRoomCurrentTime(room), isPlaying: room.isPlaying, serverTime: Date.now(), playbackRate: room.playbackRate });
  });

  // ── Playback Rate ──
  socket.on('set-playback-rate', ({ rate }) => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    if (rate < 0.25 || rate > 2) return;
    room.playbackRate = rate;
    io.to(socket.roomId).emit('playback-rate-changed', { rate });
  });

  // ── Loop A-B ──
  socket.on('set-loop', ({ start, end, enabled }) => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    room.loopStart = start;
    room.loopEnd = end;
    room.loopEnabled = enabled;
    io.to(socket.roomId).emit('loop-changed', { start, end, enabled });
  });

  // ── Bookmarks ──
  socket.on('add-bookmark', ({ time, label }) => {
    const room = rooms.get(socket.roomId);
    if (!room) return;
    const bm = { id: Date.now().toString(), time, label: label || `Момент ${room.bookmarks.length + 1}`, addedBy: socket.username };
    room.bookmarks.push(bm);
    room.bookmarks.sort((a, b) => a.time - b.time);
    io.to(socket.roomId).emit('bookmarks-update', { bookmarks: room.bookmarks });
  });

  socket.on('remove-bookmark', ({ id }) => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    room.bookmarks = room.bookmarks.filter(b => b.id !== id);
    io.to(socket.roomId).emit('bookmarks-update', { bookmarks: room.bookmarks });
  });

  // ── Drawing ──
  socket.on('draw', ({ points, color, size }) => {
    const room = rooms.get(socket.roomId);
    if (!room) return;
    const drawing = { id: Date.now(), points, color, size, by: socket.username };
    room.drawings.push(drawing);
    if (room.drawings.length > 50) room.drawings.shift();
    socket.to(socket.roomId).emit('draw', drawing);
  });

  socket.on('clear-drawings', () => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    room.drawings = [];
    io.to(socket.roomId).emit('drawings-cleared');
  });

  // ── Screenshot ──
  socket.on('share-screenshot', ({ dataUrl, caption }) => {
    const room = rooms.get(socket.roomId);
    if (!room) return;
    const msg = {
      id: Date.now().toString(),
      type: 'screenshot',
      username: socket.username,
      avatar: socket.avatar,
      dataUrl: dataUrl.slice(0, 500000), // Limit size
      caption: caption || '',
      ts: Date.now()
    };
    room.messages.push(msg);
    if (room.messages.length > 100) room.messages.shift();
    io.to(socket.roomId).emit('chat-new', msg);
  });

  // ── Mini-games ──
  socket.on('start-game', ({ type }) => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    
    if (type === 'guess-frame') {
      // Угадай кадр — хост ставит на паузу, все угадывают что будет дальше
      room.currentGame = 'guess-frame';
      room.gameData = { guesses: {}, correctAnswer: null };
      io.to(socket.roomId).emit('game-started', { type: 'guess-frame' });
      sysMsg(room, socket.roomId, '🎮 Игра: Угадай что будет дальше!');
    } else if (type === 'trivia') {
      room.currentGame = 'trivia';
      room.gameData = { question: null, answers: [], correct: null, responses: {} };
      io.to(socket.roomId).emit('game-started', { type: 'trivia' });
    }
  });

  socket.on('game-guess', ({ guess }) => {
    const room = rooms.get(socket.roomId);
    if (!room || !room.currentGame) return;
    
    if (room.currentGame === 'guess-frame') {
      room.gameData.guesses[socket.id] = { username: socket.username, guess };
      io.to(socket.roomId).emit('game-update', { guesses: Object.values(room.gameData.guesses).length });
    }
  });

  socket.on('end-game', () => {
    const room = rooms.get(socket.roomId);
    if (!room || socket.id !== room.hostId) return;
    
    io.to(socket.roomId).emit('game-ended', { gameData: room.gameData });
    room.currentGame = null;
    room.gameData = null;
  });

  // ── Stats ──
  socket.on('get-stats', (cb) => {
    const room = rooms.get(socket.roomId);
    if (!room || typeof cb !== 'function') return;
    cb(room.stats);
  });

  socket.on('export-chat', (cb) => {
    const room = rooms.get(socket.roomId);
    if (!room || typeof cb !== 'function') return;
    const chatText = room.messages.map(m => {
      if (m.type === 'system') return `[SYSTEM] ${m.text}`;
      return `[${new Date(m.ts).toLocaleString()}] ${m.username}: ${m.text}`;
    }).join('\n');
    cb(chatText);
  });

  // ── Disconnect ──
  socket.on('disconnect', () => {
    if (!socket.roomId) return;
    const room = rooms.get(socket.roomId);
    if (!room) return;

    const u = room.users.get(socket.id);
    room.users.delete(socket.id);
    room.readyUsers.delete(socket.id);
    
    // Remove votes
    for (let [id, set] of room.votes) {
      set.delete(socket.id);
    }

    if (room.hostId === socket.id) {
      const next = room.users.keys().next().value;
      room.hostId = next || null;
      if (next) {
        io.to(next).emit('you-are-host');
        // Achievement
        const nextUser = room.users.get(next);
        if (nextUser) {
          const userData = getUserData(nextUser.oderId);
          userData.stats.hostCount++;
          if (userData.stats.hostCount === 10) {
            io.to(next).emit('achievement', ACHIEVEMENTS.host_10);
          }
        }
      }
    }

    if (room.users.size === 0) {
      if (room.countdownInterval) clearInterval(room.countdownInterval);
      setTimeout(() => {
        const r = rooms.get(socket.roomId);
        if (r && r.users.size === 0) rooms.delete(socket.roomId);
      }, 5 * 60 * 1000);
    } else {
      broadcastUsers(room, socket.roomId);
      if (u) sysMsg(room, socket.roomId, `${u.avatar} ${u.username} вышел`);
      
      // Update stats
      room.stats.viewerHistory.push({ time: Date.now(), count: room.users.size });
      
      if (room.readyCheck) {
        io.to(socket.roomId).emit('ready-update', { readyUsers: Array.from(room.readyUsers), total: room.users.size });
      }
    }
  });
});

function playNext(room, roomId) {
  if (room.currentIndex + 1 >= room.playlist.length) return;
  room.currentIndex++;
  const item = room.playlist[room.currentIndex];
  room.videoUrl = item.url;
  room.currentTime = 0;
  room.isPlaying = false;
  room.playStartedAt = null;
  room.stats.videosWatched++;
  io.to(roomId).emit('load-video', { url: item.url });
  io.to(roomId).emit('playlist-update', { playlist: room.playlist, currentIndex: room.currentIndex, votes: votesObj(room) });
  sysMsg(room, roomId, `▶ ${item.title}`);
}

function usersList(room) {
  return Array.from(room.users.entries()).map(([id, d]) => ({ 
    id, username: d.username, avatar: d.avatar, isHost: id === room.hostId, muted: d.muted 
  }));
}

function broadcastUsers(room, roomId) {
  io.to(roomId).emit('users', { users: usersList(room) });
}

function sysMsg(room, roomId, text) {
  const m = { id: Date.now().toString(), type: 'system', text, ts: Date.now() };
  room.messages.push(m);
  if (room.messages.length > 100) room.messages.shift();
  io.to(roomId).emit('chat-new', m);
}

function votesObj(room) {
  return Object.fromEntries([...room.votes].map(([id, set]) => [id, set.size]));
}

function grantAchievement(socket, achievementId) {
  const ach = ACHIEVEMENTS[achievementId];
  if (ach) {
    socket.emit('achievement', ach);
  }
}

function getUserData(oderId) {
  if (!global.userData) global.userData = new Map();
  let data = global.userData.get(oderId);
  if (!data) {
    data = { oderId, achievements: [], stats: { reactions: 0, messages: 0, hostCount: 0, watchTime: 0, votes: 0 } };
    global.userData.set(oderId, data);
  }
  return data;
}

server.listen(PORT, '0.0.0.0', () => console.log(`SyncWatch :${PORT}`));
