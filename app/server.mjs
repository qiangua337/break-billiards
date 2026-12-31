import { randomBytes, randomInt } from 'node:crypto';
import childProcess from 'node:child_process';
import { existsSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { strike, step } from './shared/physics.mjs';
import { createGame, placeCue, resolveShot } from './shared/rules.mjs';

const here = fileURLToPath(import.meta.url);
const tunnelExe = resolve(dirname(here), '..', 'cloudflared.exe');
const tunnelAvailable = process.platform === 'win32' && existsSync(tunnelExe);
const alternateClient = join(process.env.SystemRoot || 'C:\\Windows','System32','OpenSSH','ssh.exe');
const alternateAvailable=process.platform==='win32'&&existsSync(alternateClient)&&existsSync(join(dirname(here),'relay-authority'));
const loopback = new Set(['127.0.0.1','::1','::ffff:127.0.0.1']);
const modes = new Set(['eight', 'nine', 'snooker']);
const reactionIds = new Set(['hello', 'nice', 'wow', 'gg', 'thanks', 'oops', 'cheer', 'clap', 'smile', 'think']);
const reconnectMs = 15 * 60_000;
const lookLimits = {portrait:7, table:7, cue:7, effect:5, venue:2};
const shareDuration = 60 * 60_000;
const expired = room => room.players.some(p => p?.offlineAt != null && Date.now()-p.offlineAt >= reconnectMs);
const mime = {
  '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8',
  '.webmanifest':'application/manifest+json', '.json':'application/json',
  '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp',
  '.avif':'image/avif', '.svg':'image/svg+xml', '.ico':'image/x-icon',
  '.woff2':'font/woff2', '.woff':'font/woff', '.ttf':'font/ttf',
  '.mp3':'audio/mpeg', '.ogg':'audio/ogg', '.wav':'audio/wav'
};
const publicFiles = new Set([
  'index.html', 'app.mjs', 'render.mjs', 'ui.css', 'sw.js', 'favicon.ico',
  'shared/physics.mjs', 'shared/rules.mjs', 'shared/bot.mjs'
]);

function lanUrls(port) {
  const wireless = [], primary = [], secondary = [];
  for (const [name, addresses] of Object.entries(networkInterfaces())) {
    for (const { address, family, internal } of addresses || []) {
      if (internal || family !== 'IPv4' ||
          !/^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(address)) continue;
      const list = /virtual|wsl|vethernet|vmware|vpn|docker|tun\d/i.test(name) ? secondary :
        /wi[- ]?fi|wlan|wireless|无线/i.test(name) ? wireless : primary;
      list.push('http://' + address + ':' + port);
    }
  }
  return [...new Set([...wireless, ...primary, ...secondary])];
}

function localRequest(req, requireOrigin = false) {
  const { localPort, localAddress, remoteAddress } = req.socket;
  const { host, origin } = req.headers;
  return loopback.has(remoteAddress) && loopback.has(localAddress)
    && ['127.0.0.1', 'localhost', '[::1]'].some(h => host === h + (localPort === 80 ? '' : ':' + localPort))
    && ((!requireOrigin && !origin) || origin === 'http://' + host)
    && !Object.keys(req.headers).some(key => /^(forwarded|x-forwarded|x-real-ip|via|cf-|proxy-)/.test(key));
}

async function serve(publicDir, req, res, getStats) {
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  function reply(status, data, type = 'text/plain; charset=utf-8') {
    res.writeHead(status, { 'Content-Type':type, 'Content-Length':Buffer.byteLength(data) });
    res.end(req.method === 'HEAD' ? undefined : data);
  }
  // Cached game assets and the pre-compressed invitation page are safe to
  // revalidate on reload. Never cache the private launcher diagnostics.
  async function sendFile(name, type, compressed = false) {
    const handle = await open(join(publicDir,name),'r');
    try {
      const info = await handle.stat();
      if (!info.isFile()) throw new Error('Not a file');
      const tag = 'W/"' + (compressed ? 'gz-' : '') + info.size.toString(16) + '-'
        + Math.trunc(info.mtimeMs * 1000).toString(16) + '"';
      res.setHeader('ETag',tag);
      const validators = (req.headers['if-none-match'] || '').split(',').map(x=>x.trim());
      if (validators.includes('*') || validators.includes(tag) || validators.includes(tag.slice(2))) {
        res.writeHead(304);
        return res.end();
      }
      if (compressed) res.setHeader('Content-Encoding','gzip');
      res.writeHead(200, {'Content-Type':type, 'Content-Length':info.size});
      if (req.method === 'HEAD') return res.end();
      await pipeline(handle.createReadStream({autoClose:false}),res);
    } catch(error) {
      if (!res.headersSent && !res.destroyed) throw error;
      res.destroy();
    } finally { await handle.close(); }
  }
  if (!['GET','HEAD'].includes(req.method)) return reply(405, 'Method not allowed');
  let file;
  try {
    file = decodeURIComponent(req.url.split('?')[0]).slice(1) || 'index.html';
  } catch { return reply(400, 'Bad request'); }
  if (file === 'healthz') return reply(200, 'ok');
  if (!getStats && file === 'index.html') {
    res.setHeader('Vary','Accept-Encoding');
    const gzip = (req.headers['accept-encoding'] || '').split(',').some(choice =>
      /^\s*gzip\s*(?:;|$)/i.test(choice) && !/;\s*q\s*=\s*0(?:\.0*)?\s*$/i.test(choice));
    if (gzip) {
      try { return await sendFile('public-page.gz',mime['.html'],true); }
      catch { /* Development builds can serve the standard page instead. */ }
    }
  }
  if (file === 'api/lan') {
    const local = getStats && localRequest(req);
    res.setHeader('Cache-Control', 'no-store');
    return reply(200, JSON.stringify(local ? getStats() : { urls:[] }), mime['.json']);
  }
  // Only game assets can be served, even when the npm project is the web root.
  const asset = /^assets\/(?:[\p{L}\p{N}_-]+\/)*[\p{L}\p{N}_-][\p{L}\p{N}._ -]*$/u.test(file);
  const type = mime[extname(file).toLowerCase()];
  if (!type || (!asset && !publicFiles.has(file) && !/^[\w-]+\.webmanifest$/.test(file))) {
    return reply(404, 'Not found');
  }
  try { await sendFile(file, type); }
  catch { reply(404, 'Not found'); }
}

function send(ws, data) {
  if (ws?.readyState !== WebSocket.OPEN) return;
  if (ws.bufferedAmount > 512 * 1024) return ws.terminate();
  ws.send(JSON.stringify(data));
}
const fail = (ws, reason, message) => send(ws, { type:'error', reason, message });
const online = p => p?.ws?.readyState === WebSocket.OPEN;
const broadcast = (room, data) => room.players.forEach(p => send(p?.ws, data));

function canShare(room, ws) {
  return tunnelAvailable && room.localOwner && ws?.localHost && ws.room === room
    && room.players[0].ws === ws && ws.seat === 0;
}

function matchWinner({bestOf, game, wins}) {
  const seat = game.winner;
  return bestOf && seat != null && wins[seat] >= Math.ceil(bestOf/2) ? seat : null;
}

function sync(room, resumedSocket = null) {
  const { code, players, seq, game, round, rematch, wins, active, bestOf, matchNo } = room;
  // round is the old globally increasing rack counter used for client resets.
  // A mutually abandoned rack consumes no match point or best-of slot.
  const matchRound = bestOf ? wins[0]+wins[1]+Number(game.winner == null) : round;
  const state = {
    type:'state', code, seq, game, round, rematch, wins,
    bestOf, targetWins:Math.ceil(bestOf/2), matchNo, matchRound, matchWinner:matchWinner(room),
    players:players.map(p => p && {
      name:p.name, online:online(p), look:p.look,
      resumeUntil:p.offlineAt == null ? undefined : p.offlineAt + reconnectMs
    }),
    busy:!!active, active:active && { ...active, elapsed:Date.now() - room.startedAt }
  };
  for (const p of players) {
    if (!online(p)) continue;
    const allowed = !!canShare(room, p.ws);
    send(p.ws, { ...state, canShare:allowed, alternate:allowed&&alternateAvailable,
      shareUrl:allowed ? room.share?.url || '' : '',
      shareUntil:allowed ? room.share?.until || 0 : undefined,
      releaseId:p === players[0] ? players[1]?.releaseId || '' : '',
      lastShot:p.ws === resumedSocket ? room.lastShot : undefined });
  }
}

function normalizeLook(value, previous) {
  const next = {...previous};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return next;
  for (const [key,max] of Object.entries(lookLimits)) {
    if (Number.isInteger(value[key]) && value[key]>=0 && value[key]<=max) next[key] = value[key];
  }
  return next;
}

function newPlayer(name, seat, look) {
  const clean = typeof name === 'string'
    ? name.replace(/[\p{Cc}\p{Cf}<>]/gu, '').trim() : '';
  return {
    name:Array.from(clean).slice(0, 16).join('') || '玩家' + (seat + 1),
    look:normalizeLook(look, {portrait:seat,table:0,cue:0,effect:1,venue:0}),
    token:randomBytes(24).toString('base64url'), ws:null, reactAfter:0
  };
}

function attach(room, seat, ws, resuming = false) {
  const player = room.players[seat];
  const old = player.ws;
  ws.room = room;
  ws.seat = seat;
  player.ws = ws;
  player.offlineAt = null;
  player.releaseId = null;
  if (old) {
    old.room = null;
    send(old, { type:'closed', reason:'replaced', message:'该座位已在另一窗口连接' });
    old.close(1000);
  }
  send(ws, { type:'joined', code:room.code, seat, token:player.token });
  sync(room, resuming ? ws : null);
}

function cueInput(msg) {
  const { angle, power = 0, spinX = 0, spinY = 0 } = msg;
  if (![angle, power, spinX, spinY].every(Number.isFinite) ||
      power < 0 || power > 1 || Math.abs(spinX) > 1 || Math.abs(spinY) > 1 ||
      Math.abs(angle) > 1e6) return null;
  return { angle, power, spinX, spinY };
}

function shoot(room, ws, input) {
  // Simulate exactly once on a private snapshot. Both clients animate the same
  // input locally, so bandwidth and jitter do not determine the frame rate.
  const next = structuredClone(room.game);
  const shot = strike(next.balls, input, next.mode);
  let steps = 0;
  do {
    if (++steps > 120 * 45) return fail(ws, 'timeout', '未能完成本次击球，请重试');
  } while (!step(next.balls, shot, next.mode));
  resolveShot(next, shot);
  room.rematch = [false, false];
  room.active = { type:'shot', seat:ws.seat, ...input, seq:++room.seq, steps };
  room.startedAt = Date.now();
  broadcast(room, room.active);
  room.timer = setTimeout(() => {
    room.lastShot = { before:room.game, input:room.active };
    room.active = null;
    room.game = next;
    if (next.winner === 0 || next.winner === 1) room.wins[next.winner]++;
    sync(room);
  }, Math.ceil(steps * 1000 / 120));
}

function enableRooms(server, publicDir) {
  const rooms = new Map();
  const sockets = new WebSocketServer({ noServer:true, maxPayload:4096, perMessageDeflate:false });
  let currentShare = null;
  function upgrade(req, socket, head, scope = null) {
    const origin = req.headers.origin;
    let valid = !origin;
    if (origin) {
      try {
        const url = new URL(origin);
        valid = ['http:', 'https:'].includes(url.protocol) &&
          (url.host === req.headers.host || url.origin === process.env.PUBLIC_ORIGIN);
      } catch { valid = false; }
    }
    // The single-file guest has an opaque origin. Only let it request the
    // room that is already shared, never the desktop's own control socket.
    if(scope){
      const fileGuest=(origin==='null'||origin==='file://'||origin==='https://appassets.androidplatform.net') &&
        req.headers['sec-websocket-protocol']==='break.guest.'+scope.room.code;
      valid=currentShare===scope&&!!scope.url&&
        (origin===scope.url||fileGuest||/^http:\/\/(?:127\.0\.0\.1|localhost):\d{1,5}$/.test(origin||''));
    }
    if (!valid || req.url !== '/ws' || sockets.clients.size >= 1200) {
      return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    }
    sockets.handleUpgrade(req, socket, head, ws => {
      ws.scope = scope;
      ws.localHost = !scope && localRequest(req, true);
      sockets.emit('connection', ws);
    });
  }
  server.on('upgrade', upgrade);

  function shareReply(ws, url, message = '') {
    const allowed = ws.room && canShare(ws.room,ws);
    send(ws, { type:'share', url, message, shareUntil:allowed ? ws.room.share?.until || 0 : undefined });
  }

  function stopSharing(scope, message = '') {
    if (!scope || currentShare !== scope) return;
    currentShare = scope.room.share = null;
    clearTimeout(scope.timer);
    if (scope.child?.pid && scope.child.exitCode == null) scope.child.kill();
    scope.proxy.close();
    scope.proxy.closeAllConnections();
    for (const ws of sockets.clients) if (ws.scope === scope) ws.terminate();
    const host = scope.room.players[0].ws;
    if (message && canShare(scope.room, host)) shareReply(host, '', message);
  }

  function shareRoom(room, ws, msg) {
    // The socket is bound to the seat on create or after a successful token
    // check on resume. Never accept a client-supplied role or destination.
    if (!canShare(room, ws) || (msg.code != null && msg.code !== room.code) ||
        (msg.token != null && msg.token !== room.players[0].token)) {
      return shareReply(ws, '', '仅开房电脑上的房主可以设置异地邀请');
    }
    if (msg.enabled === false) {
      stopSharing(room.share);
      return shareReply(ws, '', '已关闭异地邀请');
    }
    if (msg.enabled !== true) return shareReply(ws, '', '请明确选择开启或关闭');
    const alternate=msg.provider==='alternate';
    if(alternate&&!alternateAvailable)return shareReply(ws,'','此电脑未提供备用线路，请改用默认线路');
    if (room.share) {
      if (room.share.url) shareReply(ws, room.share.url);
      return;
    }
    if (currentShare) return shareReply(ws, '', '请先关闭本机其他房间的异地邀请');
    // Dedicated loopback listener: a visitor can only join this particular
    // room. Public requests cannot access the local launcher or create rooms.
    const proxy = createServer((req, res) => serve(publicDir, req, res));
    const scope = currentShare = room.share = { room, proxy, url:'' };
    const failed = () => stopSharing(scope, scope.url
      ? '外网连接已断开，请重新开启异地邀请' : '异地邀请连接失败，请检查网络或使用局域网');
    scope.timer = setTimeout(failed, 45_000);
    proxy.on('upgrade', (req, socket, head) => upgrade(req, socket, head, scope));
    proxy.on('error', failed);
    proxy.listen(0, '127.0.0.1', () => {
      if (currentShare !== scope) return;
      const destination = 'http://127.0.0.1:' + proxy.address().port;
      const env = { USERPROFILE:dirname(here) };
      for (const k of ['SystemRoot','WINDIR','TEMP','TMP','PATH']) {
        if (process.env[k]) env[k] = process.env[k];
      }
      try {
        // The optional relay authenticates only the provider using its pinned
        // public host key. It never uses the player's keys, agent or SSH config.
        const args=alternate?[
          '-T','-F','none','-o','BatchMode=yes','-o','ConnectTimeout=14',
          '-o','IdentitiesOnly=yes','-o','IdentityFile=none','-o','PubkeyAuthentication=no',
          '-o','IdentityAgent=none','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile=relay-authority',
          '-o','ServerAliveInterval=25','-o','ServerAliveCountMax=3','-o','ExitOnForwardFailure=yes',
          '-R','80:127.0.0.1:'+proxy.address().port,'nokey@localhost.run','--','--output','json'
        ]:['tunnel','--no-autoupdate','--metrics','127.0.0.1:0','--url',destination];
        scope.child = childProcess.spawn(alternate?alternateClient:tunnelExe,args,
          { windowsHide:true, shell:false, env:alternate?undefined:env, cwd:dirname(here), stdio:['ignore','pipe','pipe'] });
      } catch { return failed(); }
      const child = scope.child;
      let logs = '';
      function readLog(chunk) {
        if (scope.url || currentShare !== scope) return;
        logs = (logs + chunk.toString()).slice(-65536);
        if(alternate){
          const found=logs.match(/"subject"\s*:\s*"([a-z0-9-]{5,63}\.(?:app\.)?lhr\.life)"/i);
          if(!found)return;
          scope.url='https://'+found[1].toLowerCase();
        }else{
          const found = logs.match(/https:\/\/[a-z0-9-]{3,63}\.trycloudflare\.com(?=[\s|/"])/i);
          if (!found || !/registered tunnel connection/i.test(logs)) return;
          scope.url = found[0].toLowerCase();
        }
        logs = '';
        clearTimeout(scope.timer);
        scope.until = Date.now() + shareDuration;
        scope.timer = setTimeout(() => stopSharing(scope, '异地邀请已满 60 分钟，链接已关闭'), shareDuration);
        const host = room.players[0].ws;
        if (canShare(room, host)) shareReply(host, scope.url);
      }
      child.stdout.on('data', readLog);
      child.stderr.on('data', readLog);
      child.once('error', failed);
      child.once('exit', failed);
    });
  }

  function closeRoom(room, reason, message) {
    rooms.delete(room.code);
    clearTimeout(room.timer);
    for (const p of room.players) {
      if (!p?.ws) continue;
      p.ws.room = null;
      send(p.ws, { type:'closed', reason, message });
      p.ws.close(1000);
    }
    stopSharing(room.share);
  }

  function enter(ws, msg) {
    if (ws.room) return fail(ws, 'bound', '请先退出当前房间');
    if (ws.scope && (ws.scope !== currentShare || msg.type === 'create' ||
        String(msg.code) !== ws.scope.room.code)) {
      return fail(ws, 'missing', '此链接只可加入受邀房间');
    }
    if (msg.type === 'create') {
      if (!modes.has(msg.mode)) return fail(ws, 'mode', '请选择双人对战玩法');
      const bestOf = msg.bestOf === undefined ? 0 : msg.bestOf;
      if (![0, 1, 3, 5].includes(bestOf)) return fail(ws, 'format', '请选择一局定胜负、三局两胜或五局三胜');
      if (rooms.size >= 500) return fail(ws, 'limit', '当前房间已满，请稍后再试');
      let code;
      do { code = String(randomInt(100000, 1000000)); } while (rooms.has(code));
      const room = {
        code, players:[newPlayer(msg.name, 0, msg.look), null], game:createGame(msg.mode),
        bestOf, matchNo:1, seq:0, round:1, rematch:[false, false], wins:[0, 0],
        active:null, lastShot:null, localOwner:ws.localHost
      };
      rooms.set(code, room);
      return attach(room, 0, ws);
    }
    const code = String(msg.code ?? '').trim();
    const room = rooms.get(code);
    if (!room) return fail(ws, 'missing', '找不到房间，请检查房间号');
    if (expired(room)) {
      closeRoom(room, 'expired', '玩家离线超过 15 分钟，房间已关闭');
      return fail(ws, 'missing', '房间已过期，请重新开房');
    }
    if (msg.type === 'resume') {
      const seat = room.players.findIndex(p => p && p.token === msg.token);
      if (seat < 0 || (seat === 0 && room.localOwner && !ws.localHost)) {
        return fail(ws, 'token', '原座位已失效，请重新加入');
      }
      return attach(room, seat, ws, true);
    }
    if (room.players[1]) return fail(ws, 'full', online(room.players[1])
      ? '房间已满' : '原座位已保留。请用原浏览器重连，或联系房主释放离线座位后重新加入');
    room.players[1] = newPlayer(msg.name, 1, msg.look);
    // A replacement client needs the previous shot just like a resumed one.
    attach(room, 1, ws, !!room.lastShot);
  }

  function releaseGuest(room, ws, msg) {
    const [owner,guest] = room.players;
    if (ws.seat !== 0 || ws !== owner.ws || ws.scope || msg.code !== room.code || msg.token !== owner.token) {
      return fail(ws,'release','仅当前房主可以释放离线座位');
    }
    // A fresh id for each actual close prevents a stale confirmation from
    // removing a reconnected guest, even on a subsequent disconnection.
    if (!guest?.releaseId || guest.releaseId !== msg.releaseId || guest.ws || guest.offlineAt == null) {
      return fail(ws,'release','座位状态已更新，请重新查看房间');
    }
    if (expired(room)) return closeRoom(room, 'expired', '玩家离线超过 15 分钟，房间已关闭');
    room.players[1] = null;
    room.rematch = [false,false];
    // Scores, stats, replay, in-flight shots and all match counters stay intact.
    sync(room);
  }

  function receive(ws, msg) {
    const { type } = msg;
    if (type === 'ping') {
      if(Number.isFinite(msg.rtt)&&msg.rtt>0&&msg.rtt<=30000){
        ws.lastMs=Math.round(msg.rtt);
        ws.lastMsTime=Date.now();
      }
        const other=ws.room?.players[1-ws.seat]?.ws;
      const peerMs=other&&Date.now()-other.lastMsTime<16000?other.lastMs:null;
      return send(ws, { type:'pong', t:Number.isFinite(msg.t)?msg.t:0, peerMs });
    }
    if (['create', 'join', 'resume'].includes(type)) return enter(ws, msg);
    const { room, seat } = ws;
    if (!room) return fail(ws, 'missing', '请先加入房间');
    if (type === 'leave') return closeRoom(room, 'left', '玩家已离开，房间已关闭');
    if (type === 'share') return shareRoom(room, ws, msg);
    if (type === 'release') return releaseGuest(room, ws, msg);
    if (type === 'look') {
      const player = room.players[seat];
      player.look = normalizeLook(msg.look, player.look);
      return broadcast(room,{type,seat,look:player.look});
    }
    const ready = room.players.every(online);
    if (type === 'reaction') {
      // No untrusted text is relayed. A seat keeps its cooldown on reconnect.
      const player = room.players[seat], now = Date.now();
      if (!ready || !reactionIds.has(msg.id) || now < player.reactAfter) return;
      player.reactAfter = now + 2000;
      return broadcast(room, { type, seat, id:msg.id });
    }
    const myTurn = room.game.turn === seat && room.game.winner == null;
    if (type === 'aim') {
      if (!ready || room.active || !myTurn) return;
      const input = cueInput(msg);
      if (input && Date.now() - ws.lastAim >= 30) {
        ws.lastAim = Date.now();
        send(room.players[1 - seat].ws, { type, seat, ...input });
      }
      return;
    }
    if (!ready) return fail(ws, 'offline', '请等待对手上线');
    if (room.active) return fail(ws, 'busy', '请等球停稳');
    if (msg.seq != null && msg.seq !== room.seq) {
      fail(ws, 'stale', '球局已更新，请重新瞄准');
      return sync(room);
    }
    if (type === 'rematch') {
      room.rematch[seat] = msg.accept !== false;
      if (room.rematch.every(Boolean)) {
        if (matchWinner(room) != null) {
          room.wins = [0, 0];
          room.matchNo++;
        }
        room.game = createGame(room.game.mode);
        room.lastShot = null;
        room.game.turn = room.round++ % 2;
        room.rematch = [false, false];
        room.seq++;
      }
      return sync(room);
    }
    if (!myTurn) return fail(ws, 'turn', '当前无法击球，请等待自己的回合');
    if (type === 'place') {
      if (!room.game.ballInHand || !Number.isFinite(msg.x) || !Number.isFinite(msg.y)) {
        return fail(ws, 'invalid', '此处无法放置白球');
      }
      const placed = structuredClone(room.game);
      if (!placeCue(placed, msg.x, msg.y)) return fail(ws, 'invalid', '此处无法放置白球');
      // Normally the state doubles as the replay's final frame. Preserve the
      // exact result separately when subsequent cue placement changes it.
      if (room.lastShot) room.lastShot.after ??= room.game;
      room.game = placed;
      room.seq++;
      return sync(room);
    }
    if (type === 'shot') {
      const input = cueInput(msg);
      if (input?.power > 0) return shoot(room, ws, input);
    }
    fail(ws, 'invalid', '无效操作，请重试');
  }

  sockets.on('connection', ws => {
    ws.alive = true;
    ws.openedAt = Date.now();
    ws.lastAim = 0;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => ws.terminate());
    let last = Date.now(), budget = 180;
    ws.on('message', (data, binary) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const now = Date.now();
      budget = Math.min(180, budget + Math.max(0, now - last) * 0.12);
      last = now;
      if (--budget < 0 || binary) return ws.close(1008);
      let msg;
      try { msg = JSON.parse(data.toString()); } catch { /* invalid input */ }
      if (!msg || typeof msg.type !== 'string') return fail(ws, 'invalid', '无效的消息');
      ws.alive = true;
      try { receive(ws, msg); }
      catch (error) {
        console.error('Game action failed', error);
        fail(ws, 'invalid', '操作失败，请重试');
      }
    });
    ws.on('close', () => {
      const { room, seat } = ws;
      if (!room || room.players[seat]?.ws !== ws) return;
      room.players[seat].ws = null;
      room.players[seat].offlineAt = Date.now();
      if (seat === 1) room.players[seat].releaseId = randomBytes(16).toString('base64url');
      sync(room);
    });
  });
  const heartbeat = setInterval(() => {
    for (const ws of sockets.clients) {
      if (!ws.alive || (!ws.room && Date.now()-ws.openedAt >= 60_000)) { ws.terminate(); continue; }
      ws.alive = false;
      if (ws.readyState === WebSocket.OPEN) ws.ping();
    }
    for (const room of rooms.values()) {
      if (expired(room)) {
        closeRoom(room, 'expired', '玩家离线超过 15 分钟，房间已关闭');
      }
    }
  }, 20_000);
  heartbeat.unref();
  const clean = () => stopSharing(currentShare);
  process.once('exit', clean);
  const close = server.close.bind(server);
  server.close = callback => {
    process.off('exit', clean);
    clean();
    clearInterval(heartbeat);
    for (const room of rooms.values()) clearTimeout(room.timer);
    rooms.clear();
    for (const ws of sockets.clients) { ws.room = null; ws.terminate(); }
    sockets.close();
    return close(callback);
  };
  return () => ({
    urls:loopback.has(server.address().address) ? [] : lanUrls(server.address().port),
    activeRooms:[...rooms.values()].filter(room => room.players.some(online)).length,
    localClients:[...sockets.clients].filter(ws => ws.localHost && ws.readyState === WebSocket.OPEN).length
  });
}

export function startServer({
  port = Number(process.env.PORT || 8787), host = process.env.HOST || '127.0.0.1', publicDir = dirname(here)
} = {}) {
  const server = createServer((req, res) => serve(publicDir, req, res, getStats));
  const getStats = enableRooms(server, publicDir);
  return new Promise((accept, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      accept(server);
    });
  });
}

if (process.argv[1] && resolve(process.argv[1]) === here) {
  startServer().then(server => {
    process.once('SIGINT', () => server.close());
    process.once('SIGTERM', () => server.close());
    const { port } = server.address();
    console.log('本机试玩  http://127.0.0.1:' + port);
    if (!loopback.has(server.address().address)) {
      for (const url of lanUrls(port)) console.log('局域网邀请  ' + url);
    }
  }).catch(error => {
    console.error(error.code === 'EADDRINUSE' ? '端口已被占用，请修改 PORT 或使用已启动的服务。' : error);
    process.exitCode = 1;
  });
}
