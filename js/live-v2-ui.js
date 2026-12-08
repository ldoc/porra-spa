/**
 * Live v2 UI (SPA, fase 1) — UI, animaciones, audio, fullscreen y polling.
 *
 * Extraído de js/main.js sin cambios de lógica. Las dependencias que viven en
 * main.js se inyectan con `liveV2Ui.init({...})` antes de usar la API.
 */
(function (global) {
  'use strict';

  let AppState;
  let API_BASE;
  let fetchWithPhase;
  let liveV2Api;
  let liveApi;
  let soundApi;
  let visiblePlayers;
  let getUserTotalRealPoints;
  let calculateMatchPoints;
  let calculatePlayerMatchPoints;
  let liveV2Abbr;

  function init(deps) {
    deps = deps || {};
    AppState = deps.AppState;
    API_BASE = deps.API_BASE;
    fetchWithPhase = deps.fetchWithPhase;
    liveV2Api = deps.liveV2Api;
    liveApi = deps.liveApi;
    soundApi = deps.soundApi;
    visiblePlayers = deps.visiblePlayers;
    getUserTotalRealPoints = deps.getUserTotalRealPoints;
    calculateMatchPoints = deps.calculateMatchPoints;
    calculatePlayerMatchPoints = deps.calculatePlayerMatchPoints;
    liveV2Abbr = deps.liveV2Abbr;
  }

// Singleton AudioContext memoizado en el cableado (no en js/sound.js):
// se crea perezosamente una sola vez y solo tras el primer gesto del
// usuario (autoplay policy). Antes de eso los beeps son no-op seguros.
let _liveAudioCtx = null;
let _liveAudioUnlocked = false;
function unlockLiveAudio() {
  if (_liveAudioUnlocked) return _liveAudioCtx;
  try {
    if (typeof soundApi !== 'undefined' && soundApi.realAudioContext) {
      const ctx = soundApi.realAudioContext();
      if (ctx) {
        _liveAudioCtx = ctx;
        _liveAudioUnlocked = true;
      }
    }
  } catch (e) { /* sin audio */ }
  return _liveAudioCtx;
}

// Sonido del Live v2: preferencia persistida en localStorage (default ON).
// El AudioContext se crea perezosamente en el primer tap del usuario (unlockLiveAudio).
let _liveV2SoundEnabled = null;
function liveV2SoundEnabled() {
  if (_liveV2SoundEnabled === null) {
    try {
      _liveV2SoundEnabled = (typeof soundApi !== 'undefined' && soundApi.loadSoundEnabled)
        ? soundApi.loadSoundEnabled(localStorage) : true;
    } catch (e) { _liveV2SoundEnabled = true; }
  }
  return _liveV2SoundEnabled;
}

function setLiveV2SoundEnabled(v) {
  _liveV2SoundEnabled = !!v;
  try {
    if (typeof soundApi !== 'undefined' && soundApi.saveSoundEnabled) {
      soundApi.saveSoundEnabled(localStorage, _liveV2SoundEnabled);
    }
  } catch (e) { /* sin storage */ }
}

/** Botón 🔔/🔕 de la cabecera fija del Live v2 (zona táctil ≥44px). */
function liveV2SoundToggleHtml() {
  const on = liveV2SoundEnabled();
  return `<button type="button" id="livev2-sound-toggle" class="livev2-sound${on ? ' on' : ''}"`
    + ` aria-label="${on ? 'Silenciar sonido' : 'Activar sonido'}" aria-pressed="${on ? 'true' : 'false'}">${on ? '🔔' : '🔕'}</button>`;
}

function updateLiveV2SoundToggle(root) {
  const scope = root || document;
  const btn = scope.querySelector('#livev2-sound-toggle');
  if (!btn) return;
  const on = liveV2SoundEnabled();
  btn.textContent = on ? '🔔' : '🔕';
  btn.classList.toggle('on', on);
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  btn.setAttribute('aria-label', on ? 'Silenciar sonido' : 'Activar sonido');
}

/** Botón Reintentar del banner de error/stale (zona táctil ≥44px). */
function bindLiveV2Retry(root) {
  const scope = root || document;
  const btn = scope.querySelector('#livev2-retry');
  if (!btn || btn.dataset.bound === '1') return;
  btn.dataset.bound = '1';
  btn.addEventListener('click', () => { retryLiveV2(); });
}

function bindLiveV2SoundToggle(root) {
  const scope = root || document;
  bindLiveV2Retry(scope);
  const btn = scope.querySelector('#livev2-sound-toggle');
  if (!btn || btn.dataset.bound === '1') return;
  btn.dataset.bound = '1';
  btn.addEventListener('click', () => {
    setLiveV2SoundEnabled(!liveV2SoundEnabled());
    unlockLiveAudio(); // crea el AudioContext en un gesto del usuario
    updateLiveV2SoundToggle(scope);
  });
}

// ── Pantalla completa del Live v2 (oculta header, nav inferior y tabs) ──
let _liveV2FsChangeBound = false;
let _liveV2FsHistoryPushed = false;

function liveV2FsHistoryRef() {
  try {
    if (typeof window !== 'undefined' && window.history) return window.history;
    if (typeof history !== 'undefined') return history;
  } catch (e) { /* sin historial */ }
  return null;
}

function liveV2FsActive() {
  return typeof document !== 'undefined' && document.body.classList.contains('live-fs');
}

function liveV2FsToggleHtml() {
  const on = liveV2FsActive();
  return `<button type="button" id="livev2-fs-toggle" class="livev2-fs${on ? ' on' : ''}"`
    + ` aria-label="${on ? 'Salir de pantalla completa' : 'Pantalla completa'}">${on ? '⤡' : '⛶'}</button>`;
}

function updateLiveV2FsToggle(root) {
  const btn = (root || document).querySelector('#livev2-fs-toggle');
  if (!btn) return;
  const on = liveV2FsActive();
  btn.textContent = on ? '⤡' : '⛶';
  btn.classList.toggle('on', on);
  btn.setAttribute('aria-label', on ? 'Salir de pantalla completa' : 'Pantalla completa');
}

function enterLiveV2Fullscreen() {
  if (typeof document === 'undefined' || liveV2FsActive()) return;
  document.body.classList.add('live-fs');
  const hist = liveV2FsHistoryRef();
  if (hist && typeof hist.pushState === 'function') {
    try {
      hist.pushState({ liveFs: true }, '');
      _liveV2FsHistoryPushed = true;
    } catch (e) { _liveV2FsHistoryPushed = false; }
  }
  try { if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {}); } catch (e) { /* sin API */ }
  updateLiveV2FsToggle();
}

function exitLiveV2Fullscreen(fromHistory) {
  if (typeof document !== 'undefined') {
    document.body.classList.remove('live-fs');
    try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {}); } catch (e) { /* sin API */ }
    updateLiveV2FsToggle();
  }
  const wasPushed = _liveV2FsHistoryPushed;
  _liveV2FsHistoryPushed = false;
  if (!fromHistory && wasPushed) {
    const hist = liveV2FsHistoryRef();
    if (hist && hist.state && hist.state.liveFs && typeof hist.back === 'function') {
      try { hist.back(); } catch (e) { /* sin historial */ }
    }
  }
}

function bindLiveV2Fullscreen(root) {
  const btn = (root || document).querySelector('#livev2-fs-toggle');
  if (btn && btn.dataset.bound !== '1') {
    btn.dataset.bound = '1';
    btn.addEventListener('click', () => { if (liveV2FsActive()) exitLiveV2Fullscreen(); else enterLiveV2Fullscreen(); });
  }
  if (!_liveV2FsChangeBound && typeof document !== 'undefined') {
    _liveV2FsChangeBound = true;
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement) exitLiveV2Fullscreen();
      else updateLiveV2FsToggle();
    });
    document.addEventListener('popstate', () => {
      _liveV2FsHistoryPushed = false;
      if (liveV2FsActive()) exitLiveV2Fullscreen(true);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !liveV2FsActive()) return;
      // El modal gestiona su propio Escape (y puede no haber AppState en tests aislados).
      if (AppState) {
        const st = liveV2State();
        if (st._openMatchModal != null || st._openPlayerModal != null) return;
      }
      e.preventDefault();
      exitLiveV2Fullscreen();
    });
  }
}

/** Skeleton del Live con la salida de pantalla completa siempre disponible. */
function liveV2SkeletonHtml(bodyHtml) {
  return `<div class="livev2"><div class="livev2-fixed"><div class="livev2-status">`
    + `<span class="livev2-badge live">● CARGANDO</span>`
    + `<div class="livev2-status-right">${liveV2FsToggleHtml()}</div>`
    + `</div></div><div class="livev2-body">${bodyHtml || ''}</div></div>`;
}

/** deps de soundApi.playLiveEvent, o null si el sonido está desactivado. */
function liveV2SoundDeps() {
  if (typeof soundApi === 'undefined' || !soundApi.playLiveEvent || !soundApi.loadSoundEnabled) return null;
  let enabled = true;
  try { enabled = soundApi.loadSoundEnabled(localStorage); } catch (e) { enabled = true; }
  if (!enabled) return null;
  return { enabled, ctx: _liveAudioCtx, navigatorRef: (typeof navigator !== 'undefined' ? navigator : null) };
}

/**
 * Delta de puntos del usuario por evento nuevo de un partido, antes/después del poll.
 * Precondición: sin eventos nuevos devuelve ceros; no se usa para consultar los
 * puntos actuales de un partido (ningún caller depende de `after` en ese caso).
 */
function liveV2EventDeltas(username, eventId, newEvents, allEvents, ctx, playersById, serverNow) {
  const id = String(eventId);
  const newFor = (newEvents || []).filter(e => String(e.eventId) === id);
  if (!newFor.length) return { events: [], before: 0, after: 0 };
  const newKeys = new Set(newFor.map(e => liveV2Api.eventKey(e)));
  const allFor = (allEvents || []).filter(e => String(e.eventId) === id);
  const beforeEvents = allFor.filter(e => !newKeys.has(liveV2Api.eventKey(e)));
  const state = liveV2Api.foldMatch(beforeEvents, ctx || {});
  const meta = liveMatchMeta({ eventId: id });
  const fullCtx = { ...(ctx || {}), playersById };
  const pointsOf = (s) => liveUserMatchPoints(username, {
    eventId: id,
    status: s.status,
    stats: liveV2Api.matchStateToStats(s, fullCtx, serverNow)
  }, meta).total;
  const before = pointsOf(state);
  let prev = before;
  const out = [];
  for (const ev of liveV2Api.sortEvents(newFor)) {
    const nonScoring = ev.type === 'status' || ev.type === 'lineup';
    liveV2Api.applyEvent(state, ev, ctx || {});
    const now = pointsOf(state);
    if (!nonScoring && now !== prev) out.push({ event: ev, delta: now - prev });
    prev = now;
  }
  return { events: out, before, after: prev };
}

function liveV2StatusWhistleCount(status, period) {
  if (status === 'HT' || status === 'FT') return 3;
  if (status === 'LIVE' && (!period || period === 'period1' || period === 'period2')) return 1;
  return 0;
}

/** Silbatos de inicio/descanso/final por evento nuevo de estado (solo si el sonido está activo). */
function liveV2PlayNewEventSounds(newEvents) {
  if (!newEvents || !newEvents.length) return;
  const deps = liveV2SoundDeps();
  if (!deps) return;
  const finalized = new Set((AppState.matchStats || []).map(ms => String(ms.eventId)));
  for (const ev of newEvents) {
    if (ev.type !== 'status' || !ev.payload) continue;
    if (finalized.has(String(ev.eventId))) continue;
    const times = liveV2StatusWhistleCount(ev.payload.status, ev.payload.period);
    if (times && typeof soundApi.playWhistle === 'function') soundApi.playWhistle(deps, times);
  }
}

/** Suena rankUp/rankDown cuando mi puesto cambia respecto al poll anterior. */
function liveV2PlayRankSound(meRow, prevMe) {
  if (!meRow || !prevMe || prevMe.rank === meRow.rank) return;
  const deps = liveV2SoundDeps();
  if (!deps) return;
  soundApi.playLiveEvent({ type: meRow.rank < prevMe.rank ? 'rankUp' : 'rankDown' }, true, deps);
}

function liveState() {
  if (!AppState.live) AppState.live = {};
  return AppState.live;
}

/** Metadatos de un liveMatch: equipos desde AppState.matches o fallback a stats */
function liveMatchMeta(lm) {
  const m = (AppState.matches || []).find(x => String(x.id) === String(lm.eventId));
  if (m) {
    return { homeTeamId: m.homeTeamId, awayTeamId: m.awayTeamId, homeTeam: m.homeTeam, awayTeam: m.awayTeam, homeBadgeExt: m.homeBadgeExt, awayBadgeExt: m.awayBadgeExt, fase: m.fase, ronda: m.ronda };
  }
  const goals = (typeof liveApi !== 'undefined') ? liveApi.liveGoalsOf(lm.stats) : {};
  const ids = Object.keys(goals);
  const h = ids[0], a = ids[1];
  const name = id => (AppState.teamsMap && AppState.teamsMap[id] && AppState.teamsMap[id].name) || `Equipo ${id}`;
  return { homeTeamId: h, awayTeamId: a, homeTeam: h !== undefined ? name(h) : '?', awayTeam: a !== undefined ? name(a) : '?' };
}

/** Puntos live de un usuario en un partido: pronóstico + plantilla (provisional si no FT) */
function liveUserMatchPoints(username, lm, meta) {
  if (lm.status === 'NS') return { matchPts: 0, breakdown: [], squadPts: 0, squadDetail: [], total: 0 };
  const preds = (AppState.allPredictions || {})[username] || {};
  const pseudoMs = { eventId: lm.eventId, stats: lm.stats };
  const mp = calculateMatchPoints(preds[lm.eventId], pseudoMs, { homeTeamId: meta.homeTeamId, awayTeamId: meta.awayTeamId });
  let squadPts = 0;
  const squadDetail = [];
  const squad = (AppState.squadsCache || {})[username];
  const jugadores = (lm.stats && lm.stats.jugadores) || [];
  if (squad && jugadores.length) {
    for (const sp of squad) {
      const jd = jugadores.find(j => String(j.id) === String(sp.id));
      if (!jd) continue;
      const r = calculatePlayerMatchPoints(jd, sp, pseudoMs);
      const desglose = r.desglose || [];
      if (r.total !== 0 || desglose.length || Number(jd.minutos) > 0) {
        squadPts += r.total;
        const detail = desglose.map(d => (d.concepto === 'Portería a cero' && lm.status !== 'FT')
          ? { ...d, concepto: d.concepto + ' (provisional)' } : d);
        squadDetail.push({ nombre: sp.nombre, puntos: r.total, desglose: detail });
      }
    }
  }
  return { matchPts: mp.points, breakdown: mp.breakdown, squadPts, squadDetail, total: mp.points + squadPts };
}

/** Partidos Live de un jugador (LIVE/HT/FT) con pronóstico y desglose de plantilla. */
function liveV2PlayerMatches(username, folded) {
  const preds = (AppState.allPredictions || {})[username] || {};
  const out = [];
  for (const [id, state] of liveV2OrderedStateEntries(folded)) {
    if (!state || state.status === 'NS') continue;
    const match = (AppState.matches || []).find(m => String(m.id) === String(id));
    const matchId = match ? match.id : id;
    const lm = { eventId: matchId, stats: (folded.statsById || {})[id], status: state.status };
    const meta = liveMatchMeta(lm);
    const r = liveUserMatchPoints(username, lm, meta);
    const pred = preds[matchId] != null ? preds[matchId] : preds[String(matchId)];
    const hasPred = pred && pred.home != null && pred.away != null;
    out.push({
      eventId: matchId,
      meta,
      status: state.status,
      label: liveV2ChipLabel(state, null, liveV2ObservedMinute(id)),
      score: state.score ? { ...state.score } : null,
      prediction: hasPred ? { home: pred.home, away: pred.away } : null,
      predictionPts: r.matchPts,
      predictionBreakdown: r.breakdown || [],
      squadPts: r.squadPts,
      squadDetail: r.squadDetail || [],
      total: r.total,
    });
  }
  return out;
}

/** Suma pronóstico, plantilla y total de los partidos de un jugador. */
function liveV2PlayerSummary(matches) {
  const out = { predictionPts: 0, squadPts: 0, total: 0 };
  for (const m of matches || []) {
    out.predictionPts += m.predictionPts || 0;
    out.squadPts += m.squadPts || 0;
    out.total += m.total || 0;
  }
  return out;
}

/** Clasificación oficial (puntos reales) con caché mientras no cambien los matchStats */
function liveOfficialRows() {
  const st = liveState();
  if (st.officialRows && st.officialStatsRef === AppState.matchStats
      && st.officialPredTime === AppState._allPredictionsTime) return st.officialRows;
  const rows = visiblePlayers().map(p => ({ name: p.name, officialPoints: getUserTotalRealPoints(p.name) }));
  rows.sort((a, b) => b.officialPoints - a.officialPoints || a.name.localeCompare(b.name));
  rows.forEach((r, i) => { r.officialRank = i + 1; });
  st.officialRows = rows;
  st.officialStatsRef = AppState.matchStats;
  st.officialPredTime = AppState._allPredictionsTime;
  return rows;
}

// ============================================================
// TAB LIVE v2 (event-sourcing): fetch de eventos + clasificación incremental
// Layout A: estado (badge + puntos inline + sonido) + grid de partidos + clasificación general.
// ============================================================

const LIVEV2_CACHE_PREFIX = 'porra_live_events_';
const LIVEV2_CACHE_KEY = `${LIVEV2_CACHE_PREFIX}v2`;
const LIVEV2_CACHE_VERSION = 2;
const LIVEV2_CACHE_MAX_EVENTS = 6000;
const LIVEV2_FULL_ON_ENTRY_MS = 60 * 1000;
let _liveV2CacheRestored = false;

/** Al entrar en Live: full si falta, está pendiente o el último full tiene más de 60 s. */
function liveV2ShouldFullOnEntry(st, now) {
  const at = now == null ? Date.now() : now;
  if (!st || !st.serverTime || !Array.isArray(st.events) || !st.events.length || st._needFull) return true;
  const fullAt = Number(st._fullAt);
  return !Number.isFinite(fullAt) || at - fullAt > LIVEV2_FULL_ON_ENTRY_MS;
}

/** localStorage del Live (datos públicos) o null si no está disponible (modo privado). */
function liveV2CacheStorage() {
  try {
    const storage = global.localStorage;
    return storage && typeof storage.getItem === 'function' && typeof storage.setItem === 'function'
      ? storage : null;
  } catch (e) { return null; }
}

/** Día local en formato YYYY-MM-DD (la caché caduca al cambiar de día). */
function liveV2CacheDay(now) {
  const d = now == null ? new Date() : new Date(now);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** `real` salvo que estemos en local con `?liveSim=1`. */
function liveV2CacheSource() {
  try {
    if (typeof window !== 'undefined' && window.location && liveV2Api
      && typeof liveV2Api.wantSimSource === 'function'
      && liveV2Api.wantSimSource(window.location.search, window.location.hostname)) return 'sim';
  } catch (e) { /* sin window */ }
  return 'real';
}

function liveV2CachePhase() {
  try {
    return (AppState && AppState.appConfig && AppState.appConfig.faseJuego) || 'unknown';
  } catch (e) { return 'unknown'; }
}

/** Clave de caché acotada a día local + usuario + source + fase (null si no hay usuario). */
function liveV2CacheKey(username, now, opts) {
  if (!username) return null;
  const o = opts || {};
  const source = o.source || liveV2CacheSource();
  const phase = o.phase || liveV2CachePhase();
  return `${LIVEV2_CACHE_KEY}:${liveV2CacheDay(now)}:${username}:${source}:${phase}`;
}

/** Un full cacheado solo sirve si versión, source, fase, eventos, cursor y sello fullAt coinciden. */
function liveV2CacheIsFresh(cached, opts) {
  const o = opts || {};
  const source = o.source || liveV2CacheSource();
  const phase = o.phase || liveV2CachePhase();
  return !!cached
    && cached.version === LIVEV2_CACHE_VERSION
    && cached.source === source
    && cached.phase === phase
    && Array.isArray(cached.events)
    && typeof cached.serverTime === 'string' && !!cached.serverTime
    && Number.isFinite(cached.fullAt);
}

/** Borra las claves del Live salvo `keepKey`. Devuelve cuántas borró. */
function purgeLiveV2CacheKeys(storage, keepKey) {
  const s = storage || liveV2CacheStorage();
  if (!s) return 0;
  let removed = 0;
  try {
    const keys = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k && k.indexOf(LIVEV2_CACHE_PREFIX) === 0 && k !== keepKey) keys.push(k);
    }
    for (const k of keys) { s.removeItem(k); removed++; }
  } catch (e) { /* storage no disponible */ }
  return removed;
}

function purgeLiveV2Caches(storage) {
  return purgeLiveV2CacheKeys(storage, null);
}

/** Restaura el último full cacheado de hoy/usuario/source/fase una sola vez por carga de página. */
function restoreLiveV2Cache(st) {
  if (_liveV2CacheRestored) return;
  const username = AppState && AppState.currentUser && AppState.currentUser.name;
  const opts = { source: liveV2CacheSource(), phase: liveV2CachePhase() };
  const key = liveV2CacheKey(username, null, opts);
  if (!key) return;
  _liveV2CacheRestored = true;
  const storage = liveV2CacheStorage();
  if (!storage) return;
  try {
    purgeLiveV2CacheKeys(storage, key);
    const cached = JSON.parse(storage.getItem(key) || 'null');
    if (!liveV2CacheIsFresh(cached, opts)) return;
    st.events = cached.events;
    st.serverTime = cached.serverTime;
    st.serverNow = cached.serverTime;
    st._fullAt = cached.fullAt;
    st._needFull = !!cached.truncated;
  } catch (e) { /* caché ausente, corrupta o sin storage */ }
}

/** Ordena por ingestedAt/ts descendente y recorta a `max` eventos. */
function liveV2TrimCacheEvents(events, max = LIVEV2_CACHE_MAX_EVENTS) {
  const list = Array.isArray(events) ? events : [];
  const cap = Number.isInteger(max) && max > 0 ? max : LIVEV2_CACHE_MAX_EVENTS;
  if (list.length <= cap) return { events: list, truncated: false };
  const sorted = [...list].sort((a, b) => {
    const byIngested = new Date(b && b.ingestedAt || 0).getTime() - new Date(a && a.ingestedAt || 0).getTime();
    if (byIngested) return byIngested;
    return new Date(b && b.ts || 0).getTime() - new Date(a && a.ts || 0).getTime();
  });
  return { events: sorted.slice(0, cap), truncated: true };
}

/** Guarda el último full (eventos + cursor) para reutilizarlo como delta al recargar. */
function saveLiveV2Cache(st) {
  const username = AppState && AppState.currentUser && AppState.currentUser.name;
  const opts = { source: liveV2CacheSource(), phase: liveV2CachePhase() };
  const key = liveV2CacheKey(username, null, opts);
  if (!key) return;
  const storage = liveV2CacheStorage();
  if (!storage) return;
  const { events, truncated } = liveV2TrimCacheEvents(st.events);
  const payload = {
    version: LIVEV2_CACHE_VERSION,
    source: opts.source,
    phase: opts.phase,
    events,
    serverTime: st.serverTime || null,
    fullAt: st._fullAt || Date.now(),
    truncated,
  };
  const write = () => storage.setItem(key, JSON.stringify(payload));
  try {
    purgeLiveV2CacheKeys(storage, key);
    write();
  } catch (e) {
    purgeLiveV2CacheKeys(storage, null);
    try {
      write();
    } catch (e2) {
      try { storage.removeItem(key); } catch (e3) { /* sin storage */ }
    }
  }
}

function liveV2State() {
  if (!AppState.liveV2) {
    AppState.liveV2 = {
      viewMode: 'total', events: [], serverTime: null, prevRanks: null, polling: false, _lastRows: [], _seenEventIds: null,
      _fullAt: 0, _needFull: false, lastFetchAt: null, error: null,
      _chipChanged: {}, // eventId -> ts del último cambio de marcador (para pulso + orden)
      _chipScores: {},  // eventId -> "home-away" del poll anterior (detección de cambios)
      _chipUserPoints: {}, _chipPulse: {},
      _chipEventQueue: {},
      _rankMoves: {},
      _openMatchModal: null, _modalReturnFocus: null, _modalPrevOverflow: null, _modalKeyHandler: null,
      _openPlayerModal: null, _playerModalReturnFocus: null, _playerModalPrevOverflow: null,
      _playerModalKeyHandler: null,
    };
    restoreLiveV2Cache(AppState.liveV2);
  }
  if (!AppState.liveV2._chipChanged) AppState.liveV2._chipChanged = {};
  if (!AppState.liveV2._chipScores) AppState.liveV2._chipScores = {};
  if (!AppState.liveV2._chipPulse) AppState.liveV2._chipPulse = {};
  if (!AppState.liveV2._chipUserPoints) AppState.liveV2._chipUserPoints = {};
  if (!AppState.liveV2._chipEventQueue) AppState.liveV2._chipEventQueue = {};
  if (!AppState.liveV2._rankMoves) AppState.liveV2._rankMoves = {};
  return AppState.liveV2;
}

function closeLiveV2MatchModal() {
  const st = liveV2State();
  const overlay = typeof document !== 'undefined' ? document.getElementById('livev2-match-modal-overlay') : null;
  if (overlay) overlay.remove();
  if (st._modalKeyHandler && typeof document !== 'undefined') {
    document.removeEventListener('keydown', st._modalKeyHandler);
  }
  st._modalKeyHandler = null;
  if (typeof document !== 'undefined' && document.body) {
    document.body.style.overflow = st._modalPrevOverflow || '';
  }
  st._modalPrevOverflow = null;
  st._openMatchModal = null;
  const focus = st._modalReturnFocus;
  st._modalReturnFocus = null;
  if (focus && focus.focus) {
    try { focus.focus(); } catch (e) { /* sin foco */ }
  }
}

function refreshLiveV2MatchModal() {
  const st = liveV2State();
  if (st._openMatchModal == null) return;
  if (typeof document === 'undefined') return;
  const host = document.getElementById('livev2-match-modal');
  if (!host) return;
  const folded = liveV2Folded();
  const state = folded.states[String(st._openMatchModal)];
  if (!state) { closeLiveV2MatchModal(); return; }
  const content = host.querySelector('.livev2-match-content');
  const scrollTop = content ? content.scrollTop : null;
  const active = document.activeElement;
  const hadFocus = !!(active && typeof host.contains === 'function' && host.contains(active));
  const focusKind = hadFocus && typeof active.closest === 'function'
    ? (active.closest('[data-livev2-events-toggle]') ? 'events'
      : active.closest('[data-livev2-modal-close]') ? 'close' : null)
    : null;
  host.innerHTML = liveV2MatchModalHtml(liveV2MatchBreakdown(st._openMatchModal, state));
  const nextContent = host.querySelector('.livev2-match-content');
  if (nextContent && scrollTop != null) nextContent.scrollTop = scrollTop;
  if (hadFocus) {
    const target = focusKind === 'events'
      ? host.querySelector('[data-livev2-events-toggle]')
      : host.querySelector('.breakdown-modal-close');
    if (target && typeof target.focus === 'function') target.focus();
  }
}

function openLiveV2MatchModal(eventId) {
  if (typeof document === 'undefined') return;
  closeLiveV2MatchModal();
  closeLiveV2PlayerModal();
  const st = liveV2State();
  st._openMatchModal = String(eventId);
  st._matchEventsOpen = false;
  st._modalReturnFocus = document.activeElement || null;
  st._modalPrevOverflow = document.body.style.overflow || '';
  const overlay = document.createElement('div');
  overlay.className = 'breakdown-modal-overlay livev2-match-overlay';
  overlay.id = 'livev2-match-modal-overlay';
  overlay.innerHTML = `<div id="livev2-match-modal"></div>`;
  document.body.appendChild(overlay);
  document.body.style.overflow = 'hidden';
  const onKey = (e) => { if (e.key === 'Escape') closeLiveV2MatchModal(); };
  st._modalKeyHandler = onKey;
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeLiveV2MatchModal();
    else if (e.target.closest && e.target.closest('[data-livev2-events-toggle]')) {
      liveV2ToggleMatchEvents(st);
      refreshLiveV2MatchModal();
      const toggle = overlay.querySelector('[data-livev2-events-toggle]');
      if (toggle && typeof toggle.focus === 'function') toggle.focus();
    }
    else if (e.target.closest && e.target.closest('[data-livev2-modal-close]')) closeLiveV2MatchModal();
  });
  refreshLiveV2MatchModal();
}

function closeLiveV2PlayerModal() {
  const st = liveV2State();
  const overlay = typeof document !== 'undefined' ? document.getElementById('livev2-player-modal-overlay') : null;
  const hadModal = !!(overlay || st._openPlayerModal != null || st._playerModalPrevOverflow != null);
  if (overlay) overlay.remove();
  if (st._playerModalKeyHandler && typeof document !== 'undefined') {
    document.removeEventListener('keydown', st._playerModalKeyHandler);
  }
  st._playerModalKeyHandler = null;
  if (hadModal && typeof document !== 'undefined' && document.body) {
    document.body.style.overflow = st._playerModalPrevOverflow || '';
  }
  st._playerModalPrevOverflow = null;
  st._openPlayerModal = null;
  const focus = st._playerModalReturnFocus;
  st._playerModalReturnFocus = null;
  if (focus && focus.focus) {
    try { focus.focus(); } catch (e) { /* sin foco */ }
  }
}

function refreshLiveV2PlayerModal() {
  const st = liveV2State();
  const username = st._openPlayerModal;
  if (!username || typeof document === 'undefined') return;
  const host = document.getElementById('livev2-player-modal');
  if (!host) return;
  const players = typeof visiblePlayers === 'function' ? visiblePlayers() : [];
  const player = players.find(p => p.name === username);
  if (!player) { closeLiveV2PlayerModal(); return; }
  const matches = liveV2PlayerMatches(username, liveV2Folded());
  if (!matches.length) { closeLiveV2PlayerModal(); return; }
  const content = host.querySelector('.livev2-match-content');
  const scrollTop = content ? content.scrollTop : null;
  const active = document.activeElement;
  const hadFocus = !!(active && typeof host.contains === 'function' && host.contains(active));
  host.innerHTML = liveV2PlayerModalHtml({
    username,
    avatar: player.avatar,
    matches,
    summary: liveV2PlayerSummary(matches),
  });
  const nextContent = host.querySelector('.livev2-match-content');
  if (nextContent && scrollTop != null) nextContent.scrollTop = scrollTop;
  if (hadFocus) {
    const target = host.querySelector('.breakdown-modal-close');
    if (target && typeof target.focus === 'function') target.focus();
  }
}

function openLiveV2PlayerModal(username, returnFocusEl) {
  if (typeof document === 'undefined' || !username) return;
  const matches = liveV2PlayerMatches(username, liveV2Folded());
  if (!matches.length) return;
  const returnFocus = returnFocusEl || document.activeElement || null;
  closeLiveV2MatchModal();
  closeLiveV2PlayerModal();
  const st = liveV2State();
  st._openPlayerModal = username;
  st._playerModalReturnFocus = returnFocus;
  st._playerModalPrevOverflow = document.body.style.overflow || '';
  const overlay = document.createElement('div');
  overlay.className = 'breakdown-modal-overlay livev2-player-overlay';
  overlay.id = 'livev2-player-modal-overlay';
  overlay.innerHTML = `<div id="livev2-player-modal"></div>`;
  document.body.appendChild(overlay);
  document.body.style.overflow = 'hidden';
  const onKey = (e) => { if (e.key === 'Escape') closeLiveV2PlayerModal(); };
  st._playerModalKeyHandler = onKey;
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeLiveV2PlayerModal();
    else if (e.target.closest && e.target.closest('[data-livev2-player-close]')) closeLiveV2PlayerModal();
  });
  refreshLiveV2PlayerModal();
  const closeBtn = overlay.querySelector('[data-livev2-player-close]');
  if (closeBtn && closeBtn.focus) {
    try { closeBtn.focus(); } catch (e) { /* sin foco */ }
  }
}

/** playerId -> { nombre, posicion, equipo } desde AppState.allPlayers */
function liveV2PlayersById() {
  const out = {};
  for (const p of AppState.allPlayers || []) out[String(p.id)] = { nombre: p.nombre, posicion: p.posicion, equipo: p.equipo };
  return out;
}

/** matchId -> { homeTeamId, awayTeamId } desde AppState.matches */
function liveV2CtxById() {
  const out = {};
  for (const m of AppState.matches || []) out[m.id] = { homeTeamId: m.homeTeamId, awayTeamId: m.awayTeamId };
  return out;
}

/** ms del reloj de pared del servidor (X-Server-Time), o null si no hay. */
function liveV2PlayheadMs(st) {
  const raw = st && st.serverNow;
  if (!raw) return null;
  const t = new Date(raw).getTime();
  return Number.isFinite(t) ? t : null;
}

/** Carga inicial (forceFull) o delta (?since=serverTime); dedup por eventId|sourceId */
async function fetchLiveEvents(forceFull, _resyncGuard) {
  const st = liveV2State();
  const params = new URLSearchParams();
  if (!forceFull && st.serverTime) params.set('since', st.serverTime);
  const win = typeof window !== 'undefined' ? window : null;
  if (win && win.location && liveV2Api.wantSimSource(win.location.search, win.location.hostname)) params.set('source', 'sim');
  const qs = params.toString();
  const url = API_BASE + '/api/live/events' + (qs ? '?' + qs : '');
  const res = await fetchWithPhase(url);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const payload = await res.json();
  if (!payload || !payload.ok) {
    st.error = true;
    const detail = payload && payload.error ? String(payload.error) : 'respuesta no válida';
    throw new Error('Live events: ' + detail);
  }
  // Reloj de pared del servidor: el cursor `serverTime` es max(ingestedAt), no "ahora".
  const headerTime = res.headers && typeof res.headers.get === 'function'
    ? res.headers.get('X-Server-Time') : null;
  st.serverNow = headerTime || new Date().toISOString();

  const keyOf = e => liveV2Api.eventKey(e);
  const incoming = payload.events || [];
  const previousEvents = st.events || [];
  const previousKeys = new Set(previousEvents.map(keyOf));
  const previousSeen = st._seenEventIds instanceof Set
    ? new Set(st._seenEventIds)
    : new Set(previousKeys);
  const seedOnFull = !!st._seedOnFull;
  if (!forceFull && payload.resync && !_resyncGuard) {
    // Delta truncado/cursor inválido: NO se anexa nada; full inmediato y autoritativo.
    st._needFull = true;
    return fetchLiveEvents(true, true);
  }
  if (forceFull) {
    // Un full es autoritativo: reemplaza eventos y resetea el estado derivado,
    // pero conserva el marcador/pulso previo de los chips para detectar cambios.
    // Los eventos que ya existían siguen vistos; los nuevos del full no, para
    // que el carrusel/sonido no se los coma el full periódico.
    st.events = incoming;
    if (!previousKeys.size || seedOnFull) {
      st._seenEventIds = new Set(incoming.map(keyOf));
    } else {
      const seen = new Set();
      for (const e of incoming) {
        const k = keyOf(e);
        if (previousKeys.has(k) || previousSeen.has(k)) seen.add(k);
      }
      st._seenEventIds = seen;
    }
    st._seedOnFull = false;
    st.prevRanks = null;
    // Si el full no trae cursor, se invalida el delta (no se conserva el anterior).
    st.serverTime = payload.serverTime || null;
    st._fullAt = Date.now();
    st._needFull = false;
    saveLiveV2Cache(st);
  } else {
    const seen = new Set(st.events.map(keyOf));
    for (const e of incoming) {
      const k = keyOf(e);
      if (!seen.has(k)) { st.events.push(e); seen.add(k); }
    }
    st.serverTime = payload.serverTime || st.serverTime;
  }
  st.lastFetchAt = Date.now();
}

/** Snapshots consolidados de `livematches` (minuto/resultado de Sofascore). */
async function fetchLiveSnapshots() {
  const st = liveV2State();
  try {
    const res = await fetchWithPhase(API_BASE + '/api/live');
    if (!res || !res.ok) return;
    const payload = await res.json();
    if (!payload || !payload.ok || !Array.isArray(payload.liveMatches)) return;
    const map = {};
    for (const m of payload.liveMatches) {
      if (m && m.eventId != null) map[String(m.eventId)] = m;
    }
    st._liveSnapshots = map;
    st._snapshotsAt = Date.now();
  } catch (e) { /* sin snapshots: se usa el reloj calculado */ }
}

/** Minuto observado en `livematches`, si el snapshot está fresco. */
function liveV2ObservedMinute(eventId) {
  const st = liveV2State();
  const snap = st._liveSnapshots && st._liveSnapshots[String(eventId)];
  if (!snap || snap.minute == null) return null;
  const minute = Number(snap.minute);
  if (!Number.isFinite(minute)) return null;
  const updated = new Date(snap.lastUpdated || 0).getTime();
  if (!Number.isFinite(updated) || Date.now() - updated > 3 * 60 * 1000) return null;
  return minute;
}

/** Pliega todos los eventos (presente) → { states, statsById } */
function liveV2Folded() {
  if (typeof liveV2Api === 'undefined') return { states: {}, statsById: {} };
  const st = liveV2State();
  const ctxById = liveV2CtxById();
  const playersById = liveV2PlayersById();
  const states = liveV2Api.foldAll(st.events, ctxById);
  const statsById = {};
  const playhead = liveV2PlayheadMs(st);
  for (const [id, s] of Object.entries(states)) {
    const ctx = { ...(ctxById[id] || {}), playersById };
    statsById[id] = liveV2Api.matchStateToStats(s, ctx, playhead);
  }
  const folded = { states, statsById };
  return typeof liveV2Api.fillSnapshotGaps === 'function'
    ? liveV2Api.fillSnapshotGaps(folded, st._liveSnapshots || {}, ctxById, Date.now())
    : folded;
}

/** eventIds ya finalizados (tienen matchstat) para no duplicar con los puntos oficiales */
function liveV2FinalizedIds() {
  const set = new Set();
  for (const ms of AppState.matchStats || []) set.add(String(ms.eventId));
  return set;
}

/** Clave de ronda de un partido del calendario (liga o eliminatorias). */
function liveV2MatchRoundKey(match) {
  if (!match) return null;
  return { fase: match.fase || 'liga', ronda: match.ronda != null ? match.ronda : 0 };
}

function liveV2SameRoundKey(a, b) {
  return !!a && !!b && String(a.fase) === String(b.fase) && String(a.ronda) === String(b.ronda);
}

/** Ronda en curso: mayoria de partidos no-NS; fallback ultimo matchStats; fallback hoy. */
function liveV2CurrentRoundKey(matches, matchStats, foldedStates) {
  const ms = Array.isArray(matches) ? matches : [];
  const byId = new Map(ms.map(m => [String(m.id), m]));
  const counts = new Map();
  for (const [id, state] of Object.entries(foldedStates || {})) {
    if (!state || state.status === 'NS') continue;
    const m = byId.get(String(id));
    if (!m) continue;
    const key = `${m.fase || 'liga'}|${m.ronda}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  if (counts.size) {
    let best = null, bestN = -1;
    for (const [key, n] of counts) { if (n > bestN) { bestN = n; best = key; } }
    const [fase, ronda] = best.split('|');
    return { fase, ronda: ronda === 'null' ? 0 : (Number.isFinite(Number(ronda)) ? Number(ronda) : ronda) };
  }
  const stats = Array.isArray(matchStats) ? matchStats : [];
  let last = null, lastTs = -Infinity;
  for (const s of stats) {
    const m = byId.get(String(s.eventId));
    if (!m || !isFinite(m.fechaTs)) continue;
    if (m.fechaTs > lastTs) { lastTs = m.fechaTs; last = m; }
  }
  if (last) return liveV2MatchRoundKey(last);
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = dayStart.getTime() + 86400000;
  for (const m of ms) {
    if (!isFinite(m.fechaTs)) continue;
    const at = m.fechaTs * 1000;
    if (at >= dayStart.getTime() && at < dayEnd) return liveV2MatchRoundKey(m);
  }
  return null;
}

/** Puntos consolidados (pron. + plantilla) de una ronda, por usuario, con cache. */
function liveV2JornadaOfficial(roundKey, users) {
  const ls = liveState();
  const key = roundKey ? `${roundKey.fase}|${roundKey.ronda}` : null;
  const canCache = key != null && Array.isArray(AppState.matchStats)
    && AppState._allPredictionsTime != null;
  if (canCache && ls.jornadaRows && ls.jornadaRoundKey === key
    && ls.jornadaStatsRef === AppState.matchStats
    && ls.jornadaPredTime === AppState._allPredictionsTime
    && ls.jornadaSquadsRef === AppState.squadsCache) return ls.jornadaRows;
  const out = {};
  if (canCache) {
    const roundMatchIds = new Set(
      (AppState.matches || [])
        .filter(m => liveV2SameRoundKey(liveV2MatchRoundKey(m), roundKey))
        .map(m => String(m.id))
    );
    const subset = (AppState.matchStats || [])
      .filter(ms => roundMatchIds.has(String(ms.eventId)));
    for (const name of users) {
      let pred = 0, squad = 0;
      for (const ms of subset) {
        const lm = { eventId: ms.eventId, stats: ms.stats, status: 'FT' };
        const r = liveUserMatchPoints(name, lm, liveMatchMeta(lm));
        pred += r.matchPts;
        squad += r.squadPts;
      }
      out[name] = { pred, squad, total: pred + squad };
    }
  } else {
    for (const name of users) out[name] = { pred: 0, squad: 0, total: 0 };
  }
  ls.jornadaRows = out;
  ls.jornadaRoundKey = key;
  ls.jornadaStatsRef = AppState.matchStats;
  ls.jornadaPredTime = AppState._allPredictionsTime;
  ls.jornadaSquadsRef = AppState.squadsCache;
  return out;
}

const LIVEV2_VIEWS = ['total', 'jornada', 'enjuego'];

function liveV2ViewMode() {
  const v = AppState.liveV2 && AppState.liveV2.viewMode;
  return LIVEV2_VIEWS.indexOf(v) >= 0 ? v : 'total';
}

/** Filas con metrica de la vista activa: total / jornada / en juego. */
function liveV2Rows(folded) {
  const st = liveV2State();
  const view = liveV2ViewMode();
  const official = liveOfficialRows();
  const officialByName = {};
  for (const r of official) officialByName[r.name] = r.officialPoints;
  const finalized = liveV2FinalizedIds();
  const players = visiblePlayers();
  const me = AppState.currentUser && AppState.currentUser.name;
  const roundKey = view === 'jornada'
    ? liveV2CurrentRoundKey(AppState.matches, AppState.matchStats, (folded && folded.states) || {})
    : null;
  const jornada = view === 'jornada'
    ? liveV2JornadaOfficial(roundKey, players.map(p => p.name))
    : null;
   const rows = players.map(pl => {
    let delta = 0, deltaRonda = 0;
    for (const id of Object.keys(folded.statsById || {})) {
      if (finalized.has(String(id))) continue; // ya cuenta en los puntos oficiales
      const match = (AppState.matches || []).find(m => String(m.id) === String(id));
      const state = folded.states[id];
      const status = state?.status || 'NS';
      if (status === 'NS') continue;
      const lm = { eventId: match ? match.id : id, stats: folded.statsById[id], status };
      const r = liveUserMatchPoints(pl.name, lm, liveMatchMeta(lm));
      delta += r.total;
      if (roundKey && match && liveV2SameRoundKey(liveV2MatchRoundKey(match), roundKey)) deltaRonda += r.total;
    }
    const officialPoints = officialByName[pl.name] || 0;
    const jo = (jornada && jornada[pl.name]) || { total: 0 };
    const row = {
      name: pl.name, avatar: pl.avatar, isMe: pl.name === me,
      officialPoints, pointsDelta: delta, deltaRonda,
      jornadaOfficial: jo.total,
    };
    // en juego = sesion en directo sin consolidar (LIVE/HT y FT pendiente de subir):
    // los puntos de un partido terminado no desaparecen hasta que se consolida
    row.livePoints = view === 'total' ? officialPoints + delta
      : view === 'jornada' ? jo.total + deltaRonda
      : delta;
    return row;
  });
  return liveV2Api.rankRows(rows, st.prevRanks);
}

function liveV2Esc(s) {
  return liveV2Api.escapeHtml(s);
}

/** Etiqueta de estado del chip: NS, LIVE 63', HT o FT (LIVE si no hay minuto). */
function liveV2ChipLabel(state, playheadTs, observedMinute) {
  if (!state) return 'SIN EMPEZAR';
  if (state.status === 'NS') return 'SIN EMPEZAR';
  if (state.status === 'HT') return 'DESCANSO';
  if (state.status === 'FT') return 'FINAL';
  if (state.status === 'LIVE' && observedMinute != null) {
    const observed = Number(observedMinute);
    if (Number.isFinite(observed)) return `EN JUEGO ${observed}'`;
  }
  const ts = playheadTs != null
    ? playheadTs
    : (typeof AppState !== 'undefined' && AppState ? liveV2PlayheadMs(liveV2State()) : null);
  const api = (typeof liveV2Api !== 'undefined' && liveV2Api) || global.liveV2Api;
  let minute = null;
  if (api && typeof api.matchClockAt === 'function') {
    minute = api.matchClockAt(state, ts);
  }
  if (minute == null) minute = state.lastMinute;
  if (minute == null) return 'EN JUEGO';
  return `EN JUEGO ${minute}'`;
}

/** true si hay al menos un partido en juego (LIVE o descanso HT). */
function liveV2HasInPlay(folded) {
  return Object.values((folded && folded.states) || {}).some(s => s && (s.status === 'LIVE' || s.status === 'HT'));
}

function liveV2BadgeSrc(teamId, ext) {
  return teamId != null ? `data/imgEquipos/${teamId}.${ext || 'webp'}` : null;
}

function liveV2MatchBreakdown(eventId, state) {
  const me = AppState.currentUser && AppState.currentUser.name;
  const match = (AppState.matches || []).find(m => String(m.id) === String(eventId));
  const id = match ? match.id : eventId;
  const status = (state && state.status) || 'NS';
  const folded = (typeof liveV2Api !== 'undefined' && typeof liveV2Api.foldAll === 'function')
    ? liveV2Folded()
    : { states: {}, statsById: {} };
  let stats = (folded.statsById && folded.statsById[id]) || null;
  if (!stats && status !== 'NS' && state && typeof liveV2Api !== 'undefined' && liveV2Api.matchStateToStats) {
    const ctx = { ...(liveV2CtxById()[id] || {}), playersById: liveV2PlayersById() };
    stats = liveV2Api.matchStateToStats(state, ctx, liveV2PlayheadMs(liveV2State()));
  }
  const meta = liveMatchMeta({ eventId: id, stats });
  const lm = { eventId: id, stats, status };
  const r = liveUserMatchPoints(me, lm, meta);
  const preds = me ? ((AppState.allPredictions || {})[me] || {}) : {};
  const pred = preds[id] != null ? preds[id] : preds[String(id)];
  const hasPred = pred && pred.home != null && pred.away != null;
  const events = (typeof liveV2Api !== 'undefined' && liveV2Api.feedEventsForMatch)
    ? liveV2Api.feedEventsForMatch(
        liveV2State().events || [], id,
        liveV2FeedCtxById(folded),
        liveV2PlayersById(), { includeSeed: true })
    : [];
  return {
    eventId: id,
    meta,
    status,
    label: liveV2ChipLabel(state, null, liveV2ObservedMinute(id)),
    score: state && state.score ? { ...state.score } : null,
    loggedIn: !!me,
    prediction: hasPred ? { home: pred.home, away: pred.away } : null,
    predictionPts: r.matchPts,
    predictionBreakdown: r.breakdown || [],
    squadPts: r.squadPts,
    squadDetail: r.squadDetail || [],
    total: r.total,
    events,
    eventsCount: events.length,
  };
}

function liveV2ToggleMatchEvents(st) {
  st._matchEventsOpen = !st._matchEventsOpen;
  return st._matchEventsOpen;
}

function liveV2EventRowBodyHtml(v) {
  const minute = v.minuteText
    ? `<span class="livev2-event-min">${liveV2Esc(v.minuteText)}</span>` : '';
  const team = v.teamName
    ? `<span class="livev2-event-team">${liveV2Esc(v.teamName)}</span>` : '';
  const detail = v.detail
    ? `<span class="livev2-event-detail">· ${liveV2Esc(v.detail)}</span>` : '';
  return `<div class="livev2-event-line1">`
    + `<span class="livev2-event-icon">${liveV2Esc(v.icon)}</span>${minute}`
    + `<span class="livev2-event-text" title="${liveV2Esc(v.text)}">${liveV2Esc(v.text)}</span>`
    + `</div>`
    + `<div class="livev2-event-line2">${[team, detail].filter(Boolean).join(' ')}</div>`;
}

function liveV2MatchModalHtml(d) {
  const score = d.score ? `${liveV2Esc(d.score.home)}-${liveV2Esc(d.score.away)}` : '–';
  const homeBadge = liveV2BadgeSrc(d.meta.homeTeamId, d.meta.homeBadgeExt);
  const awayBadge = liveV2BadgeSrc(d.meta.awayTeamId, d.meta.awayBadgeExt);
  const badge = (src, cls) => src
    ? `<img class="livev2-modal-badge ${cls}" src="${liveV2Esc(src)}" alt="" loading="lazy">`
    : '';
  const predScore = d.prediction
    ? `<div class="livev2-modal-pred-score">Tú ${liveV2Esc(d.prediction.home)}-${liveV2Esc(d.prediction.away)}</div>`
    : `<div class="livev2-modal-empty">Sin pronóstico</div>`;
  const predPts = d.prediction
    ? `<div class="livev2-modal-subtotal">${d.predictionPts > 0 ? '+' : ''}${d.predictionPts} pts</div>`
    : '';
  const predBreakdown = d.predictionBreakdown.length
    ? `<ul class="livev2-modal-list">${d.predictionBreakdown.map(x => `<li>${liveV2Esc(x)}</li>`).join('')}</ul>`
    : '';
  const squad = d.squadDetail.length
    ? `<div class="livev2-modal-squad">${d.squadDetail.map(p => `
        <div class="livev2-modal-player">
          <span class="livev2-modal-player-name">${liveV2Esc(p.nombre)}</span>
          <b class="${p.puntos >= 0 ? 'positive' : 'negative'}">${p.puntos > 0 ? '+' : ''}${p.puntos} pts</b>
          <small>${p.desglose.map(x => liveV2Esc(x.concepto)).join(' · ')}</small>
        </div>`).join('')}</div>`
    : d.status === 'NS'
      ? `<div class="livev2-modal-note">El partido aún no ha empezado</div>`
      : `<div class="livev2-modal-empty">Ningún jugador de tu plantilla en este partido</div>`;
  const note = d.status === 'NS'
    ? `<div class="livev2-modal-note">El partido aún no ha empezado</div>`
    : '';
  const loggedOut = `<div class="livev2-modal-note">Inicia sesión para ver tu desglose</div>`;
  const body = d.loggedIn
    ? `<div class="livev2-modal-section"><h4>🎯 Pronóstico</h4>${predScore}${predPts}${predBreakdown}</div>`
      + `<div class="livev2-modal-section"><h4>👥 Plantilla</h4>${squad}</div>`
      + `<div class="livev2-modal-total">Total: <b>${d.total > 0 ? '+' : ''}${d.total} pts</b></div>`
    : loggedOut;
  const eventViews = Array.isArray(d.events) ? d.events : [];
  const eventsOpen = !!liveV2State()._matchEventsOpen;
  const eventsSection = d.eventsCount > 0
    ? `<div class="livev2-match-events">`
      + `<button type="button" class="livev2-match-events-toggle" data-livev2-events-toggle `
      + `aria-expanded="${eventsOpen ? 'true' : 'false'}"`
      + `${eventsOpen ? ' aria-controls="livev2-match-events-list"' : ''}>`
      + `<span>📣 Eventos · ${d.eventsCount}</span>`
      + `<span class="livev2-match-events-chev">${eventsOpen ? '▾' : '▸'}</span>`
      + `</button>`
      + (eventsOpen
        ? `<div id="livev2-match-events-list" class="livev2-match-events-list">`
          + eventViews.map(v => `<div class="livev2-match-event">${liveV2EventRowBodyHtml(v)}</div>`).join('')
          + `</div>`
        : '')
      + `</div>`
    : '';
  return `<div class="breakdown-modal livev2-match-modal" role="dialog" aria-modal="true" aria-labelledby="livev2-match-modal-title">`
    + `<div class="breakdown-modal-header">`
    + `<h3 class="breakdown-modal-title" id="livev2-match-modal-title">${liveV2Esc(d.meta.homeTeam)} - ${liveV2Esc(d.meta.awayTeam)}</h3>`
    + `<button class="breakdown-modal-close" data-livev2-modal-close="1" aria-label="Cerrar">✕</button>`
    + `</div>`
    + `<div class="breakdown-modal-content livev2-match-content">`
    + `<div class="livev2-modal-score">${badge(homeBadge, 'home')}<b>${score}</b>`
    + `<span class="livev2-modal-state">${liveV2Esc(d.label)}</span>${badge(awayBadge, 'away')}</div>`
    + note
    + body
    + eventsSection
    + `</div>`
    + `</div>`;
}

function liveV2PlayerMatchHtml(m) {
  const homeBadge = liveV2BadgeSrc(m.meta.homeTeamId, m.meta.homeBadgeExt);
  const awayBadge = liveV2BadgeSrc(m.meta.awayTeamId, m.meta.awayBadgeExt);
  const badge = (src, cls) => src
    ? `<img class="livev2-modal-badge ${cls}" src="${liveV2Esc(src)}" alt="" loading="lazy">`
    : '';
  const score = m.score ? `${liveV2Esc(m.score.home)}-${liveV2Esc(m.score.away)}` : '–';
  const pred = m.prediction
    ? `<div class="livev2-player-pred">`
      + `<span>Pronóstico ${liveV2Esc(m.prediction.home)}-${liveV2Esc(m.prediction.away)}</span>`
      + `<b class="${m.predictionPts >= 0 ? 'positive' : 'negative'}">`
      + `${m.predictionPts > 0 ? '+' : ''}${m.predictionPts} pts</b></div>`
      + ((m.predictionBreakdown || []).length
        ? `<ul class="livev2-modal-list">${m.predictionBreakdown.map(x => `<li>${liveV2Esc(x)}</li>`).join('')}</ul>`
        : '')
    : `<div class="livev2-modal-empty">Sin pronóstico</div>`;
  const squad = (m.squadDetail || []).length
    ? `<div class="livev2-modal-squad">${m.squadDetail.map(p => `
        <div class="livev2-modal-player">
          <span class="livev2-modal-player-name">${liveV2Esc(p.nombre)}</span>
          <b class="${p.puntos >= 0 ? 'positive' : 'negative'}">${p.puntos > 0 ? '+' : ''}${p.puntos} pts</b>
          <small>${(p.desglose || []).map(x => liveV2Esc(x.concepto)).join(' · ')}</small>
        </div>`).join('')}</div>`
    : `<div class="livev2-modal-empty">Ningún jugador de su plantilla en este partido</div>`;
  return `<div class="livev2-player-match">`
    + `<div class="livev2-player-match-head">`
    + badge(homeBadge, 'home')
    + `<span class="livev2-player-team">${liveV2Esc(m.meta.homeTeam || '?')}</span>`
    + `<b>${score}</b>`
    + `<span class="livev2-player-team away">${liveV2Esc(m.meta.awayTeam || '?')}</span>`
    + badge(awayBadge, 'away')
    + `</div>`
    + `<div class="livev2-player-state">${liveV2Esc(m.label)}</div>`
    + pred
    + squad
    + `</div>`;
}

function liveV2PlayerModalHtml(data) {
  const matches = Array.isArray(data.matches) ? data.matches : [];
  const s = data.summary || { predictionPts: 0, squadPts: 0, total: 0 };
  const body = matches.length
    ? matches.map(liveV2PlayerMatchHtml).join('')
    : `<div class="livev2-modal-empty">Sin partidos en directo ahora mismo</div>`;
  const avatar = data.avatar ? liveV2Esc(data.avatar) : '⚽';
  return `<div class="breakdown-modal livev2-match-modal livev2-player-modal" role="dialog" aria-modal="true" aria-labelledby="livev2-player-modal-title">`
    + `<div class="breakdown-modal-header">`
    + `<h3 class="breakdown-modal-title" id="livev2-player-modal-title">${avatar} ${liveV2Esc(data.username)}</h3>`
    + `<button class="breakdown-modal-close" data-livev2-player-close="1" aria-label="Cerrar">✕</button>`
    + `</div>`
    + `<div class="breakdown-modal-content livev2-match-content">`
    + `<div class="livev2-player-summary">`
    + `<span class="livev2-player-summary-total">⚡ Total Live <b>${s.total}</b></span>`
    + `<span class="livev2-player-summary-item pred">🎯 Pron. <b>${s.predictionPts}</b></span>`
    + `<span class="livev2-player-summary-item squad">👥 Plantilla <b>${s.squadPts}</b></span>`
    + `</div>`
    + body
    + `</div></div>`;
}

/** Datos derivados de un chip: se usan tanto para crear el HTML como para parchearlo. */
function liveV2ChipData(eventId, state) {
  // foldAll usa claves string (ids de partido); normaliza a match.id (number) para liveMatchMeta
  const match = (AppState.matches || []).find(m => String(m.id) === String(eventId));
  const st = liveV2State();
  const snap = st._liveSnapshots && st._liveSnapshots[String(eventId)];
  const meta = liveMatchMeta({ eventId: match ? match.id : eventId, stats: snap && snap.stats });
  const me = AppState.currentUser && AppState.currentUser.name;
  const preds = me ? ((AppState.allPredictions || {})[me] || {}) : {};
  const matchId = match ? match.id : eventId;
  const pred = preds[matchId] != null ? preds[matchId] : preds[String(matchId)];
  const hasPred = pred && pred.home != null && pred.away != null;
  const predictionText = hasPred ? `Tú ${pred.home}-${pred.away}` : 'S/P';
  const pulse = st._chipPulse && st._chipPulse[String(eventId)];
  const pulseCls = pulse ? ` score-${pulse.state}` : '';
  const pulseTitle = pulse
    ? pulse.state === 'fav' ? ' · marcador cambiado, sumas puntos'
      : pulse.state === 'hurt' ? ' · marcador cambiado, restas puntos'
      : ' · marcador cambiado, sin efecto en tus puntos'
    : '';
  const label = liveV2ChipLabel(state, null, liveV2ObservedMinute(eventId));
  return {
    meta,
    score: state && state.score ? `${state.score.home}-${state.score.away}` : '–',
    label,
    chipCls: ((state && state.status) || 'NS').toLowerCase(),
    cls: `livev2-cell${state && (state.status === 'LIVE' || state.status === 'HT') ? ' live' : ''}`
      + `${state && state.status === 'FT' ? ' ft' : ''}`
      + pulseCls,
    predictionText,
    chipMetaText: `${label} · ${predictionText}`,
    fullTitle: `${meta.homeTeam} ${state && state.score ? `${state.score.home}-${state.score.away}` : '–'} ${meta.awayTeam} · ${label} · ${predictionText}${pulseTitle}`,
    homeBadge: liveV2BadgeSrc(meta.homeTeamId, meta.homeBadgeExt),
    awayBadge: liveV2BadgeSrc(meta.awayTeamId, meta.awayBadgeExt),
    homeAbbr: liveV2Abbr(meta.homeTeam),
    awayAbbr: liveV2Abbr(meta.awayTeam),
  };
}

function liveV2ChipEventId(target) {
  const chip = target && typeof target.closest === 'function'
    ? target.closest('[data-livev2-chip]') : null;
  return chip ? chip.getAttribute('data-livev2-chip') : null;
}

function bindLiveV2Chips(root) {
  const host = (root || document).querySelector('#livev2-chips-host');
  if (!host || host.dataset.bound === '1') return;
  host.dataset.bound = '1';
  const openFromEvent = (e) => {
    const id = liveV2ChipEventId(e.target);
    if (id == null) return;
    e.preventDefault();
    openLiveV2MatchModal(id);
  };
  host.addEventListener('click', openFromEvent);
  host.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    openFromEvent(e);
  });
}

function bindLiveV2Rows(root) {
  const host = (root || document).querySelector('#livev2-rows');
  if (!host || host.dataset.bound === '1') return;
  host.dataset.bound = '1';
  const openFromEvent = (e) => {
    const row = e.target.closest ? e.target.closest('[data-livev2-row]') : null;
    if (!row) return;
    e.preventDefault();
    openLiveV2PlayerModal(row.getAttribute('data-livev2-row'), row);
  };
  host.addEventListener('click', openFromEvent);
  host.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    openFromEvent(e);
  });
}

function liveV2ChipHtml(eventId, state) {
  const d = liveV2ChipData(eventId, state);
  const hb = d.homeBadge
    ? `<img class="livev2-cell-badge home" src="${d.homeBadge}" alt="" loading="lazy" onerror="this.onerror=null;this.src='data/imgEquipos/default.webp'">`
    : '';
  const ub = d.awayBadge
    ? `<img class="livev2-cell-badge away" src="${d.awayBadge}" alt="" loading="lazy" onerror="this.onerror=null;this.src='data/imgEquipos/default.webp'">`
    : '';
  return `<div class="${d.cls}" data-livev2-chip="${liveV2Esc(eventId)}" role="button" tabindex="0" title="${liveV2Esc(d.fullTitle)}" aria-label="${liveV2Esc(d.fullTitle)}">`
    + hb
    + `<span class="livev2-cell-team">${liveV2Esc(d.homeAbbr)}</span>`
    + `<span class="livev2-cell-score">${liveV2Esc(d.score)}</span>`
    + `<span class="livev2-chip-meta">`
    + `<span class="livev2-chip-state ${liveV2Esc(d.chipCls)}">${liveV2Esc(d.label)}</span>`
    + `<span class="livev2-cell-pred">${liveV2Esc(d.predictionText)}</span>`
    + `<span class="livev2-chip-event" aria-hidden="true"></span>`
    + `</span>`
    + `<span class="livev2-cell-team">${liveV2Esc(d.awayAbbr)}</span>`
    + ub
    + `</div>`;
}

/** Actualiza un chip existente sin recrear sus nodos. */
function patchLiveV2Chip(el, eventId, state) {
  const d = liveV2ChipData(eventId, state);
  if (el.className !== d.cls) el.className = d.cls;
  if (el.getAttribute('title') !== d.fullTitle) el.setAttribute('title', d.fullTitle);
  if (el.getAttribute('aria-label') !== d.fullTitle) el.setAttribute('aria-label', d.fullTitle);

  const homeBadge = el.querySelector('.livev2-cell-badge.home');
  if (homeBadge && d.homeBadge && homeBadge.getAttribute('src') !== d.homeBadge) {
    homeBadge.setAttribute('src', d.homeBadge);
  }
  const awayBadge = el.querySelector('.livev2-cell-badge.away');
  if (awayBadge && d.awayBadge && awayBadge.getAttribute('src') !== d.awayBadge) {
    awayBadge.setAttribute('src', d.awayBadge);
  }

  const teams = el.querySelectorAll('.livev2-cell-team');
  if (teams[0] && teams[0].textContent !== d.homeAbbr) teams[0].textContent = d.homeAbbr;
  if (teams[1] && teams[1].textContent !== d.awayAbbr) teams[1].textContent = d.awayAbbr;

  const scoreEl = el.querySelector('.livev2-cell-score');
  if (scoreEl && scoreEl.textContent !== d.score) scoreEl.textContent = d.score;

  const stateEl = el.querySelector('.livev2-chip-state');
  if (stateEl) {
    const cls = `livev2-chip-state ${d.chipCls}`;
    if (stateEl.className !== cls) stateEl.className = cls;
    if (stateEl.textContent !== d.label) stateEl.textContent = d.label;
  }
  const predEl = el.querySelector('.livev2-cell-pred');
  if (predEl && predEl.textContent !== d.predictionText) predEl.textContent = d.predictionText;
}

function createLiveV2Chip(eventId, state) {
  const tmp = document.createElement('div');
  tmp.innerHTML = liveV2ChipHtml(eventId, state).trim();
  return tmp.firstElementChild;
}

/**
 * Parchea el grid de chips por `data-livev2-chip`: solo crea/elimina nodos si
 * cambia el conjunto de partidos; el resto se actualiza en sitio y se reordena.
 */
function updateLiveV2Chips(root, folded) {
  const host = (root || document).querySelector('#livev2-chips-host');
  if (!host) return;
  const entries = liveV2OrderedStateEntries(folded);
  const desired = new Set(entries.map(([id]) => String(id)));
  const existing = new Map();
  host.querySelectorAll('[data-livev2-chip]').forEach(el => {
    existing.set(el.getAttribute('data-livev2-chip'), el);
  });
  for (const [key, el] of existing) {
    if (!desired.has(key)) { el.remove(); existing.delete(key); }
  }

  if (!entries.length) {
    if (!host.querySelector('.livev2-empty')) {
      const empty = document.createElement('div');
      empty.className = 'livev2-empty';
      empty.textContent = 'Sin partidos en directo ahora mismo';
      host.appendChild(empty);
    }
    return;
  }
  host.querySelectorAll('.livev2-empty').forEach(el => el.remove());

  for (const [id, state] of entries) {
    const key = String(id);
    let el = existing.get(key);
    if (!el) {
      el = createLiveV2Chip(id, state);
      if (!el) continue;
      host.appendChild(el);
      existing.set(key, el);
    }
    patchLiveV2Chip(el, id, state);
  }

  let prev = null;
  for (const [id] of entries) {
    const el = existing.get(String(id));
    if (!el) continue;
    if (prev) {
      if (prev.nextElementSibling !== el) host.insertBefore(el, prev.nextElementSibling);
    } else if (host.firstElementChild !== el) {
      host.insertBefore(el, host.firstElementChild);
    }
    prev = el;
  }
  liveV2ScheduleChipGlowTimers(host);
}

/** Timestamp de kickoff (segundos Unix) de un partido, o Infinity si no se conoce */
function liveV2KickoffTs(eventId) {
  const m = (AppState.matches || []).find(x => String(x.id) === String(eventId));
  return m && isFinite(m.fechaTs) ? m.fechaTs : Infinity;
}

function liveV2ChipPulseState(delta) {
  if (delta > 0) return 'fav';
  if (delta < 0) return 'hurt';
  return 'neutral';
}

/**
 * Detecta cambios de marcador entre polls comparando el `score` plegado.
 * Al cambiar, guarda `changedAt` (para pulso + salto al frente). Puro sobre AppState.
 */
function liveV2DetectChipChanges(folded) {
  const st = liveV2State();
  const now = Date.now();
  const me = AppState.currentUser && AppState.currentUser.name;
  const finalized = liveV2FinalizedIds();
  const prevPoints = st._chipUserPoints || {};
  const nextPoints = {};
  for (const [id, s] of Object.entries((folded && folded.states) || {})) {
    const key = String(id);
    const cur = s && s.score ? `${s.score.home}-${s.score.away}` : null;
    const prev = st._chipScores[key];
    const match = (AppState.matches || []).find(m => String(m.id) === key);
    let total = 0;
    if (me && match) {
      const lm = { eventId: match.id, stats: (folded.statsById || {})[id], status: (s && s.status) || 'NS' };
      total = liveUserMatchPoints(me, lm, liveMatchMeta(lm)).total;
    }
    nextPoints[key] = total;
    if (prev != null && cur != null && prev !== cur && !finalized.has(key)) {
      st._chipChanged[key] = now;
      const before = prevPoints[key];
      const delta = before != null ? total - before : 0;
      st._chipPulse[key] = { state: liveV2ChipPulseState(delta), delta, at: now };
    } else {
      delete st._chipPulse[key];
    }
    st._chipScores[key] = cur;
  }
  st._chipUserPoints = nextPoints;
}

/**
 * Orden fijo de los chips: hora de kickoff ascendente y, a igualdad, id.
 * El cambio de marcador solo pulsa la caja; ya no la mueve de sitio.
 */
function liveV2OrderedStateEntries(folded) {
  return Object.entries((folded && folded.states) || {}).sort((a, b) => {
    const byKickoff = liveV2KickoffTs(a[0]) - liveV2KickoffTs(b[0]);
    if (byKickoff) return byKickoff;
    return String(a[0]).localeCompare(String(b[0]), undefined, { numeric: true });
  });
}

/** Texto del delta de puntos: ▲ +N / ▼ N / +0 */
function liveV2DeltaText(d) {
  if (d > 0) return `▲ +${d}`;
  if (d < 0) return `▼ ${d}`;
  return '+0';
}

/** Mantiene el pulso hasta el siguiente poll y lo retira solo (mantiene posición) */
function liveV2ScheduleChipGlowTimers(root) {
  const st = liveV2State();
  const now = Date.now();
  const interval = (AppState.liveRefreshSecs || 60) * 1000;
  (root || document).querySelectorAll('.livev2-cell.score-fav, .livev2-cell.score-hurt, .livev2-cell.score-neutral').forEach(chip => {
    const id = chip.getAttribute('data-livev2-chip');
    const pulse = id != null && st._chipPulse ? st._chipPulse[id] : null;
    if (!pulse) return;
    const remaining = interval - (now - pulse.at);
    if (remaining <= 0) {
      chip.classList.remove('score-fav', 'score-hurt', 'score-neutral');
      return;
    }
    setTimeout(() => {
      const cur = st._chipPulse && st._chipPulse[id];
      if (cur && cur.at === pulse.at) chip.classList.remove('score-fav', 'score-hurt', 'score-neutral');
    }, remaining);
  });
}

const LIVEV2_RANK_MOVE_MS = 30000;

function liveV2DetectRankMoves(rows, prevByName, prevMoves, now) {
  const next = { ...(prevMoves || {}) };
  for (const r of rows) {
    const p = prevByName && prevByName[r.name];
    if (p && p.rank !== r.rank) next[r.name] = { delta: p.rank - r.rank, at: now };
  }
  return next;
}

function liveV2RankMoveView(name, moves, now) {
  const m = moves && moves[name];
  if (!m || now - m.at >= LIVEV2_RANK_MOVE_MS) {
    return { text: '=', cls: 'eq', label: 'Sin cambios' };
  }
  if (m.delta > 0) {
    return {
      text: `▲${m.delta}`,
      cls: 'up',
      label: `Sube ${m.delta} ${m.delta === 1 ? 'puesto' : 'puestos'}`,
    };
  }
  if (m.delta < 0) {
    const n = Math.abs(m.delta);
    return {
      text: `▼${n}`,
      cls: 'down',
      label: `Baja ${n} ${n === 1 ? 'puesto' : 'puestos'}`,
    };
  }
  return { text: '=', cls: 'eq', label: 'Sin cambios' };
}

function liveV2PointsDiffClass(d) {
  return d > 0 ? 'up' : d < 0 ? 'down' : 'eq';
}

function liveV2RowPointsClass(d) {
  return d > 0 ? ' points-up' : d < 0 ? ' points-down' : '';
}

function liveV2PointsDiffText(d) {
  return d > 0 ? `+${d}pts` : d < 0 ? `${d}pts` : '';
}

function liveV2PointsDiffLabel(d) {
  if (d > 0) return `Suma ${d} puntos en este refresco`;
  if (d < 0) return `Resta ${Math.abs(d)} puntos en este refresco`;
  return 'Sin cambios de puntos';
}

function liveV2RowAriaLabel(r) {
  return `Ver desglose de ${r.name}, puesto ${r.rank}, ${r.livePoints} puntos`;
}

function liveV2RowHtml(r) {
  const move = r.rankMove || { text: '=', cls: 'eq', label: 'Sin cambios' };
  const diff = r.pointsDiff || 0;
  return `<div class="livev2-row${r.isMe ? ' me' : ''}${liveV2RowPointsClass(diff)}"`
    + ` data-livev2-row="${liveV2Esc(r.name)}" role="button" tabindex="0"`
    + ` aria-label="${liveV2Esc(liveV2RowAriaLabel(r))}">`
    + `<div class="livev2-inner">`
    + `<span class="livev2-rank-group">`
    + `<span class="livev2-rank">${r.rank}</span>`
    + `<span class="livev2-rank-move ${move.cls}" aria-label="${liveV2Esc(move.label)}">${liveV2Esc(move.text)}</span>`
    + `</span>`
    + `<span class="livev2-avatar">${liveV2Esc(r.avatar) || '⚽'}</span>`
    + `<span class="livev2-name">${liveV2Esc(r.name)}</span>`
    + `<span class="livev2-pts">${r.livePoints}</span>`
    + `<span class="livev2-pts-diff ${liveV2PointsDiffClass(diff)}" aria-label="${liveV2Esc(liveV2PointsDiffLabel(diff))}">${liveV2PointsDiffText(diff)}</span>`
    + `<span class="livev2-row-chevron" aria-hidden="true">›</span>`
    + `</div></div>`;
}

/** innerHTML de las celdas del grid de partidos ('' si no hay ninguno en folded.states) */
function liveV2ChipsHtml(folded) {
  return liveV2OrderedStateEntries(folded).map(([id, s]) => liveV2ChipHtml(id, s)).join('');
}

const LIVEV2_CHIP_EVENT_MS = 8000;
const _liveV2ChipEventTimers = new Map();
const _liveV2ChipEventActive = new Set();

function liveV2ChipEventText(view) {
  return [view.icon, view.minuteText, view.text, view.detail ? `· ${view.detail}` : '']
    .filter(Boolean).join(' ');
}

function liveV2ChipSoundKind(view) {
  return view && view.type === 'goal' ? 'goal' : 'beep';
}

function liveV2AppendChipViews(queue, views) {
  const out = Array.isArray(queue) ? queue : [];
  const seen = new Set(out.map(v => v.key));
  for (const v of (views || [])) {
    if (!v || seen.has(v.key)) continue;
    out.push(v);
    seen.add(v.key);
  }
  return out;
}

function liveV2ChipElement(eventId) {
  if (typeof document === 'undefined') return null;
  const chips = document.querySelectorAll('[data-livev2-chip]');
  for (const el of chips) {
    if (el.getAttribute('data-livev2-chip') === String(eventId)) return el;
  }
  return null;
}

function liveV2PlayChipEventSound(view) {
  const deps = liveV2SoundDeps();
  if (!deps || typeof soundApi === 'undefined') return;
  if (liveV2ChipSoundKind(view) === 'goal') {
    if (typeof soundApi.playFile === 'function') soundApi.playFile('sounds/gol_otro.mp3', deps);
  } else if (typeof soundApi.playBeep === 'function') {
    soundApi.playBeep(deps);
  }
}

function liveV2ClearChipEvents() {
  for (const timer of _liveV2ChipEventTimers.values()) clearTimeout(timer);
  _liveV2ChipEventTimers.clear();
  _liveV2ChipEventActive.clear();
  liveV2State()._chipEventQueue = {};
  if (typeof document === 'undefined') return;
  document.querySelectorAll('[data-livev2-chip]').forEach(el => {
    const meta = el.querySelector('.livev2-chip-meta');
    if (meta) meta.classList.remove('has-event');
    const layer = el.querySelector('.livev2-chip-event');
    if (layer) layer.innerHTML = '';
  });
}

function liveV2StartNextChipEvent(eventId) {
  const st = liveV2State();
  const id = String(eventId);
  if (_liveV2ChipEventActive.has(id)) return;
  const queue = st._chipEventQueue && st._chipEventQueue[id];
  if (!queue || !queue.length) return;
  const el = liveV2ChipElement(id);
  if (!el) { delete st._chipEventQueue[id]; return; }
  const meta = el.querySelector('.livev2-chip-meta');
  const layer = el.querySelector('.livev2-chip-event');
  if (!meta || !layer) return;

  const view = queue.shift();
  if (!queue.length) delete st._chipEventQueue[id];
  _liveV2ChipEventActive.add(id);

  const text = liveV2ChipEventText(view);
  const srEvents = typeof document !== 'undefined' ? document.getElementById('livev2-sr-events') : null;
  if (srEvents) {
    const announcement = document.createElement('span');
    announcement.className = 'livev2-sr-event';
    announcement.textContent = text;
    srEvents.appendChild(announcement);
    setTimeout(() => {
      if (announcement.parentNode) announcement.parentNode.removeChild(announcement);
    }, 2500);
  }
  layer.className = `livev2-chip-event ${view.tone || ''}`.trim();
  layer.innerHTML = '';
  const span = document.createElement('span');
  span.textContent = text;
  span.title = text;
  layer.appendChild(span);
  meta.classList.add('has-event');
  liveV2PlayChipEventSound(view);

  if (!liveV2PrefersReducedMotion() && typeof span.animate === 'function') {
    const width = layer.clientWidth || 100;
    const track = span.scrollWidth || width;
    span.animate(
      [{ transform: `translateX(${width}px)` }, { transform: `translateX(${-track}px)` }],
      { duration: LIVEV2_CHIP_EVENT_MS, easing: 'linear', fill: 'forwards' }
    );
  } else {
    span.classList.add('static');
  }

  const timer = setTimeout(() => {
    meta.classList.remove('has-event');
    layer.innerHTML = '';
    _liveV2ChipEventActive.delete(id);
    _liveV2ChipEventTimers.delete(id);
    liveV2StartNextChipEvent(id);
  }, LIVEV2_CHIP_EVENT_MS);
  _liveV2ChipEventTimers.set(id, timer);
}

function liveV2EnqueueChipEvents(newEvents) {
  if (!newEvents || !newEvents.length) return;
  if (typeof liveV2Api === 'undefined'
    || !liveV2Api.FEED_TYPES || !liveV2Api.feedEventsForMatch) return;
  const st = liveV2State();
  if (!st._chipEventQueue) st._chipEventQueue = {};
  const ctx = liveV2FeedCtxById(liveV2Folded());
  const players = liveV2PlayersById();
  const byMatch = new Map();
  for (const ev of newEvents) {
    if (!ev || !liveV2Api.FEED_TYPES.has(ev.type)) continue;
    if (ev.payload && ev.payload.seed) continue;
    const id = String(ev.eventId);
    if (!byMatch.has(id)) byMatch.set(id, new Set());
    byMatch.get(id).add(liveV2Api.eventKey(ev));
  }
  for (const [id, keys] of byMatch) {
    const views = liveV2Api.feedEventsForMatch(st.events, id, ctx, players, { includeSeed: false })
      .filter(v => keys.has(v.key))
      .reverse();
    if (!views.length) continue;
    st._chipEventQueue[id] = liveV2AppendChipViews(st._chipEventQueue[id] || [], views);
    liveV2StartNextChipEvent(id);
  }
}

function liveV2TeamName(teamId) {
  const t = AppState.teamsMap && AppState.teamsMap[teamId];
  return t && t.name ? t.name : `Equipo ${teamId}`;
}

function liveV2FeedCtxById(folded) {
  const out = {};
  for (const m of AppState.matches || []) {
    const s = folded && folded.states ? folded.states[String(m.id)] : null;
    out[String(m.id)] = {
      eventId: m.id,
      homeTeamId: m.homeTeamId,
      awayTeamId: m.awayTeamId,
      homeTeam: m.homeTeam || liveV2TeamName(m.homeTeamId),
      awayTeam: m.awayTeam || liveV2TeamName(m.awayTeamId),
      homeBadge: liveV2BadgeSrc(m.homeTeamId, m.homeBadgeExt),
      awayBadge: liveV2BadgeSrc(m.awayTeamId, m.awayBadgeExt),
      scoreHome: s && s.score ? s.score.home : 0,
      scoreAway: s && s.score ? s.score.away : 0,
    };
  }
  return out;
}

function liveV2StatusBadge(st) {
  st = st || liveV2State();
  const age = st.lastFetchAt ? Math.max(0, Math.floor((Date.now() - st.lastFetchAt) / 1000)) : null;
  const title = age != null ? `Actualizado hace ${age}s` : 'Sin actualizar';
  if (st.error) return { text: '⚠️ Sin conexión', cls: 'error', title };
  if (age != null && age > 90) return { text: `⏸ Datos de hace ${age}s`, cls: 'stale', title };
  return { text: '● EN DIRECTO', cls: 'live', title };
}

/** Estado puro tras un poll: éxito fija la hora y limpia error; fallo conserva la última hora. */
function liveV2NextPollState(st, ok, now) {
  return {
    lastFetchAt: ok ? now : (st ? st.lastFetchAt : null),
    error: ok ? null : true,
  };
}

/** Repinta solo el badge y el estado del botón de reintento (sin tocar filas/chips). */
function updateLiveV2Badge(root) {
  const scope = root || document;
  const badgeEl = scope.querySelector('.livev2-badge');
  if (!badgeEl) return;
  const badge = liveV2StatusBadge();
  badgeEl.textContent = badge.text;
  badgeEl.className = `livev2-badge ${badge.cls}`;
  badgeEl.setAttribute('title', badge.title);
  updateLiveV2RetryState(scope);
}

function updateLiveV2RetryState(root) {
  const btn = (root || document).querySelector('#livev2-retry');
  if (!btn) return;
  const busy = !!liveV2State().polling;
  btn.disabled = busy;
  btn.setAttribute('aria-busy', busy ? 'true' : 'false');
  btn.textContent = busy ? '↻ Reintentando…' : '↻ Reintentar';
}

/** Reintento manual: fuerza un full y repinta el subtab Live sin recargar la página. */
async function retryLiveV2() {
  const st = liveV2State();
  if (st.polling) { updateLiveV2RetryState(); return; }
  const root = document.querySelector('.resultados-scroll .livev2') || document.querySelector('.livev2');
  if (!root) return;
  st.polling = true;
  _liveV2CountdownStart = Date.now();
  _liveV2CountdownPaused = false;
  liveV2UpdateCountdown();
  updateLiveV2RetryState(root);
  let target = root;
  try {
    st._needFull = true;
    const html = await renderLiveV2Tab();
    const scroll = root.parentElement;
    target = scroll && scroll.classList.contains('resultados-scroll') ? scroll : root;
    target.innerHTML = html;
    liveV2ScheduleChipGlowTimers(target);
    bindLiveV2SoundToggle(target);
    bindLiveV2Fullscreen(target);
    bindLiveV2Chips(target);
    bindLiveV2Rows(target);
  } finally {
    st.polling = false;
    updateLiveV2Badge(target);
  }
}

/** Desglose de MIS puntos en la vista activa (o la indicada). */
function liveV2HeaderBreakdown(folded, view) {
  const out = { total: 0, predictionPts: 0, squadPts: 0 };
  const me = AppState.currentUser && AppState.currentUser.name;
  if (!me) return out;
  const v = view || (AppState.liveV2 ? liveV2ViewMode() : 'total');
  const finalized = liveV2FinalizedIds();
  if (v === 'jornada') {
    const roundKey = liveV2CurrentRoundKey(AppState.matches, AppState.matchStats, (folded && folded.states) || {});
    const jo = liveV2JornadaOfficial(roundKey, [me])[me] || { pred: 0, squad: 0 };
    out.predictionPts += jo.pred;
    out.squadPts += jo.squad;
    for (const [id, state] of Object.entries((folded && folded.states) || {})) {
      if (finalized.has(String(id))) continue;
      const status = (state && state.status) || 'NS';
      if (status === 'NS') continue;
      const match = (AppState.matches || []).find(m => String(m.id) === String(id));
      if (!match || !liveV2SameRoundKey(liveV2MatchRoundKey(match), roundKey)) continue;
      const lm = { eventId: match.id, stats: (folded.statsById || {})[id], status };
      const r = liveUserMatchPoints(me, lm, liveMatchMeta(lm));
      out.predictionPts += r.matchPts;
      out.squadPts += r.squadPts;
    }
    out.total = out.predictionPts + out.squadPts;
    return out;
  }
  for (const [id, state] of Object.entries((folded && folded.states) || {})) {
    if (finalized.has(String(id))) continue;
    const status = (state && state.status) || 'NS';
    if (status === 'NS') continue;
    const match = (AppState.matches || []).find(m => String(m.id) === String(id));
    if (!match) continue;
    const lm = { eventId: match.id, stats: (folded.statsById || {})[id], status };
    const r = liveUserMatchPoints(me, lm, liveMatchMeta(lm));
    out.predictionPts += r.matchPts;
    out.squadPts += r.squadPts;
    out.total += r.total;
  }
  return out;
}

function liveV2HeaderBreakdownHtml(b) {
  return `<span class="livev2-breakdown-total">⚡ <b>${b.total}</b></span>`
    + `<span class="livev2-breakdown-item pred">🎯 Pron. <b>${b.predictionPts}</b></span>`
    + `<span class="livev2-breakdown-item squad">👥 Plantilla <b>${b.squadPts}</b></span>`;
}

/** Definiciones de las vistas del Live (icono, tooltip y título de sección). */
const LIVEV2_VIEW_DEFS = [
  { key: 'total', icon: '🏆', title: 'Clasificación total', section: 'Clasificación en vivo' },
  { key: 'jornada', icon: '📅', title: 'Solo puntos de la jornada', section: 'Jornada en vivo' },
  { key: 'enjuego', icon: '⚡', title: 'Solo partidos en juego', section: 'Partidos en vivo' },
];

/** Título de sección de la vista indicada (o la activa si no se pasa argumento). */
function liveV2SectionTitle(view) {
  const v = view || (AppState.liveV2 ? liveV2ViewMode() : 'total');
  const def = LIVEV2_VIEW_DEFS.find(d => d.key === v);
  return def ? def.section : 'Clasificación en vivo';
}

/** Segmented control de vistas; deshabilita jornada/enjuego según los datos. */
function liveV2ViewSegHtml(folded) {
  const view = liveV2ViewMode();
  const st = AppState.liveV2 || {};
  const hasEvents = (st.events || []).length > 0;
  const inPlay = liveV2HasInPlay(folded);
  const hasRound = !!liveV2CurrentRoundKey(AppState.matches, AppState.matchStats, (folded && folded.states) || {});
  const btn = (def, disabled) =>
    `<button type="button" class="livev2-viewseg-btn${def.key === view ? ' on' : ''}" data-livev2-view="${def.key}"`
    + ` title="${def.title}" aria-label="${def.title}"${disabled ? ' disabled' : ''}>${def.icon}</button>`;
  return `<div class="livev2-viewseg" role="group" aria-label="Vista de la clasificación">`
    + btn(LIVEV2_VIEW_DEFS[0], false)
    + btn(LIVEV2_VIEW_DEFS[1], !hasRound)
    + btn(LIVEV2_VIEW_DEFS[2], !hasEvents && !inPlay)
    + `</div>`;
}

/** Parchea seg (on/disabled) y titulo de seccion tras un poll o cambio de vista. */
function updateLiveV2ViewChrome(root, folded) {
  const view = liveV2ViewMode();
  const titleEl = root.querySelector('#livev2-section-title');
  if (titleEl) titleEl.textContent = liveV2SectionTitle(view);
  const hasEvents = (liveV2State().events || []).length > 0;
  const inPlay = liveV2HasInPlay(folded);
  const hasRound = !!liveV2CurrentRoundKey(AppState.matches, AppState.matchStats, (folded && folded.states) || {});
  root.querySelectorAll('[data-livev2-view]').forEach(btn => {
    const v = btn.getAttribute('data-livev2-view');
    btn.classList.toggle('on', v === view);
    if (v === 'jornada') btn.disabled = !hasRound;
    if (v === 'enjuego') btn.disabled = !hasEvents && !inPlay;
  });
}

/** Cambia de vista: recalcula filas con el ultimo folded, sin fetch. */
function liveV2SetView(view, folded) {
  if (LIVEV2_VIEWS.indexOf(view) < 0) return;
  const st = liveV2State();
  if (st.viewMode === view) return;
  st.viewMode = view;
  st.prevRanks = null; // baseline neutro: primera comparacion util llega con el proximo poll
  const snap = folded || liveV2Folded();
  const rows = liveV2Rows(snap);
  for (const r of rows) {
    r.pointsDiff = 0;
    // Baseline neutro al cambiar de vista: los movimientos del poll de la vista
    // anterior no se reponen; la primera comparacion util llega con el proximo poll.
    r.rankMove = { text: '=', cls: 'eq', label: 'Sin cambios' };
  }
  st._lastRows = liveV2Snapshot(rows);
  if (typeof document === 'undefined') return;
  const root = document.querySelector('.resultados-scroll .livev2') || document.querySelector('.livev2');
  if (!root) return;
  const container = document.getElementById('livev2-rows');
  if (container) container.innerHTML = rows.map(liveV2RowHtml).join('');
  const breakdownEl = root.querySelector('#livev2-breakdown');
  if (breakdownEl) {
    // El seg vive DENTRO de #livev2-breakdown: se desmonta antes de reemplazar el
    // innerHTML y se re-engancha despues, para no perder el nodo (listeners + dataset.bound).
    const segEl = breakdownEl.querySelector('.livev2-viewseg');
    breakdownEl.innerHTML = liveV2HeaderBreakdownHtml(liveV2HeaderBreakdown(snap, view));
    if (segEl) breakdownEl.appendChild(segEl);
  }
  updateLiveV2ViewChrome(root, snap);
}

/** Selector de vistas: bind delegado del seg (una sola vez por nodo). */
function bindLiveV2Views(root) {
  const scope = root || document;
  const seg = scope.querySelector('.livev2-viewseg');
  if (!seg || seg.dataset.bound === '1') return;
  seg.dataset.bound = '1';
  seg.addEventListener('click', (e) => {
    const btn = e.target.closest ? e.target.closest('[data-livev2-view]') : null;
    if (!btn || btn.disabled) return;
    liveV2SetView(btn.getAttribute('data-livev2-view'));
  });
}

/** HTML de layout A (sin el header de subtabs, que lo pone renderResultadosTab) */
function renderLiveV2Html(rows, folded) {
  const chips = liveV2ChipsHtml(folded);
  const status = liveV2StatusBadge();
  const breakdown = liveV2HeaderBreakdown(folded);
  return `<div class="livev2">`
    + `<div class="livev2-fixed">`
    + `<div class="livev2-status">`
    + `<span class="livev2-badge ${status.cls}" title="${liveV2Esc(status.title)}">${status.text}</span>`
    + `<button type="button" id="livev2-retry" class="livev2-retry" aria-label="Reintentar conexión">↻ Reintentar</button>`
    + `<div class="livev2-status-right">`
    + liveV2CountdownHtml()
    + liveV2FsToggleHtml()
    + liveV2SoundToggleHtml()
    + `</div>`
    + `</div>`
    + `<div class="livev2-breakdown" id="livev2-breakdown">${liveV2HeaderBreakdownHtml(breakdown)}${liveV2ViewSegHtml(folded)}</div>`
    + `<div class="livev2-grid" id="livev2-chips-host">`
    + (chips || `<div class="livev2-empty">Sin partidos en directo ahora mismo</div>`)
    + `</div>`
    + `<div id="livev2-sr-events" class="livev2-sr-only" aria-live="polite" aria-atomic="false"></div>`
    + `</div>`
    + `<div class="livev2-body">`
    + `<div class="livev2-section-title" id="livev2-section-title">${liveV2Esc(liveV2SectionTitle())}</div>`
    + `<div class="livev2-rows" id="livev2-rows" aria-live="polite">${rows.map(liveV2RowHtml).join('')}</div>`
    + `</div>`
    + `</div>`;
}

// ── Animación "elevar 3D" + motivo (Task 7) ─────────────────────────────

const LIVEV2_FLIGHT_MS = 700;
const LIVEV2_REASON_MS = 2500;
const LIVEV2_REASON_TYPES = {
  goal: 1, goal_cancelled: 1, penalty_saved: 1, assist: 1, rating: 1,
  score: 1, match_final: 1, substitution: 1,
};
let _liveV2SettleTimer = null;

/** Snapshot ligero de filas (rank + puntos) para comparar en el siguiente update */
function liveV2Snapshot(rows) {
  return rows.map(r => ({ name: r.name, rank: r.rank, livePoints: r.livePoints }));
}

function liveV2PrefersReducedMotion() {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (e) { return false; }
}

/** Count-up de un número de puntos de `from` a `to` */
function liveV2CountUp(el, from, to, duration) {
  if (!el || from === to) { if (el) el.textContent = to; return; }
  if (typeof requestAnimationFrame !== 'function') { el.textContent = to; return; }
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const t0 = now();
  const tick = (t) => {
    const k = Math.min(1, (t - t0) / duration);
    const eased = 1 - Math.pow(1 - k, 3);
    el.textContent = Math.round(from + (to - from) * eased);
    if (k < 1) requestAnimationFrame(tick); else el.textContent = to;
  };
  requestAnimationFrame(tick);
}

/** playerId relevante de un evento (playerId o payload.scorerId/keeperId) */
function liveV2EventPlayerId(ev) {
  if (!ev) return null;
  const p = ev.payload || {};
  const id = ev.playerId != null ? ev.playerId : (p.scorerId != null ? p.scorerId : (p.keeperId != null ? p.keeperId : null));
  return id != null ? String(id) : null;
}

/** Usuarios cuya plantilla incluye al jugador del evento (mapeo evento→fila por plantilla) */
function liveV2UsersAffectedBy(ev) {
  const pid = liveV2EventPlayerId(ev);
  if (!pid) return [];
  const out = [];
  for (const [user, squad] of Object.entries(AppState.squadsCache || {})) {
    if (Array.isArray(squad) && squad.some(sp => String(sp.id) === pid)) out.push(user);
  }
  return out;
}

/** Eventos con delta != 0 ordenados por impacto absoluto y limitados a `limit`. */
function liveV2TopContributions(list, limit = 3) {
  return [...(list || [])].filter(x => x.delta !== 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, limit);
}

/** Línea de motivo de un evento con su delta; null si el evento no tiene etiqueta. */
function liveV2ReasonLine(ev, delta) {
  const label = liveV2Api.liveV2ReasonForEvent
    ? liveV2Api.liveV2ReasonForEvent(ev, liveV2PlayersById(), delta)
    : liveV2Api.reasonLabel(ev, { delta });
  return label ? { icon: label.icon, text: label.text, delta } : null;
}

/** HTML del cartel de motivo: líneas, "+N más" y total. */
function liveV2ReasonHtml(reason) {
  const lines = (reason.lines || []).map(l =>
    `<div class="livev2-reason-line">${l.icon} ${liveV2Esc(l.text)} <b>${liveV2DeltaText(l.delta)}</b></div>`
  ).join('');
  const more = reason.more ? `<div class="livev2-reason-more">+${reason.more} más</div>` : '';
  const total = `<div class="livev2-reason-total">Total <b>${liveV2DeltaText(reason.total)}</b></div>`;
  return lines + more + total;
}

/**
 * Elige la fila "protagonista" y su motivo a partir de las filas que cambiaron
 * (puesto y/o puntos) y de los eventos nuevos del último poll.
 * Mapeo: evento→usuario por plantilla (squadsCache); si no hay datos de plantilla
 * se cae al evento relevante más reciente. Prioriza siempre la fila propia.
 * Devuelve `{ name, rankDelta, pointsDelta, lines, total, more }` o `null`.
 */
function liveV2MoverReason(rows, prevByName, newEvents) {
  if (typeof liveV2Api === 'undefined') return null;
  const finalized = new Set((AppState.matchStats || []).map(ms => String(ms.eventId)));
  const freshEvents = (newEvents || []).filter(ev => ev && !finalized.has(String(ev.eventId)));
  const relevant = freshEvents.filter(e => LIVEV2_REASON_TYPES[e.type]);
  const changed = [];
  for (const r of rows) {
    const p = prevByName ? prevByName[r.name] : null;
    const rankDelta = p ? p.rank - r.rank : 0;
    const pointsDelta = p ? r.livePoints - p.livePoints : 0;
    if (rankDelta !== 0 || pointsDelta !== 0) changed.push({ name: r.name, rankDelta, pointsDelta });
  }
  if (!changed.length) return null;

  const evByUser = {};
  for (const ev of relevant) {
    for (const u of liveV2UsersAffectedBy(ev)) {
      const cur = evByUser[u];
      if (!cur || new Date(ev.ts).getTime() >= new Date(cur.ts).getTime()) evByUser[u] = ev;
    }
  }
  const score = (c) => {
    let s = Math.abs(c.pointsDelta) * 10 + Math.abs(c.rankDelta) * 3;
    if (evByUser[c.name]) s += 300;
    if (rows.some(r => r.name === c.name && r.isMe)) s += 1000;
    return s;
  };
  changed.sort((a, b) => score(b) - score(a));
  const pick = changed[0];
  // El evento fallback se elige por ts máximo (no por orden del array: fetchLiveEvents
  // añade los eventos en el orden crudo de la API, no necesariamente cronológico).
  const newestRelevant = relevant.length
    ? relevant.reduce((a, b) => (new Date(a.ts).getTime() >= new Date(b.ts).getTime() ? a : b))
    : null;

  const st = liveV2State();
  const ctxById = liveV2CtxById();
  const playersById = liveV2PlayersById();
  const serverNow = liveV2PlayheadMs(st);
  const byMatch = {};
  for (const ev of freshEvents) (byMatch[String(ev.eventId)] = byMatch[String(ev.eventId)] || []).push(ev);
  const contributions = [];
  if (typeof calculateMatchPoints === 'function' && typeof calculatePlayerMatchPoints === 'function') {
    // byMatch ya se construyó desde freshEvents, que excluye los finalizados.
    for (const [id, events] of Object.entries(byMatch)) {
      const res = liveV2EventDeltas(pick.name, id, events, st.events, ctxById[id] || {}, playersById, serverNow);
      for (const d of res.events) contributions.push(d);
    }
  }
  if (contributions.length) {
    const labeled = contributions
      .map(d => ({ ...d, line: liveV2ReasonLine(d.event, d.delta) }))
      .filter(x => x.line);
    if (labeled.length) {
      const top = liveV2TopContributions(labeled, 3);
      const lines = top.map(x => x.line);
      const more = Math.max(0, labeled.length - top.length);
      return { name: pick.name, rankDelta: pick.rankDelta, pointsDelta: pick.pointsDelta,
        lines, total: pick.pointsDelta, more };
    }
  }

  const ev = evByUser[pick.name] || newestRelevant;
  if (!ev) return null;
  // Solo se puede atribuir el delta del poll a un evento cuando es el único del
  // poll. Otros tipos (match_final, score, substitution, roja...) también mueven
  // puntos/minutos; con varios eventos no se reparte el total (sería inventado).
  const attributableDelta = freshEvents.length === 1 ? pick.pointsDelta : 0;
  const label = liveV2Api.liveV2ReasonForEvent
    ? liveV2Api.liveV2ReasonForEvent(ev, liveV2PlayersById(), attributableDelta)
    : liveV2Api.reasonLabel(ev, { delta: attributableDelta });
  if (!label) return null;
  return { name: pick.name, rankDelta: pick.rankDelta, pointsDelta: attributableDelta,
    lines: [label], total: attributableDelta, more: 0 };
}

/** Etiqueta flotante del motivo sobre la fila indicada; se retira tras ~2.5 s */
function liveV2ShowReason(container, rowEl, reason) {
  if (!container || !rowEl || !reason) return;
  container.querySelectorAll('.livev2-reason').forEach(el => el.remove());
  const el = document.createElement('div');
  el.className = 'livev2-reason' + (reason.total < 0 ? ' neg' : '');
  el.setAttribute('aria-live', 'polite');
  el.innerHTML = liveV2ReasonHtml(reason);
  // Se coloca DEBAJO de la fila para no quedar oculto por la cabecera fija (.livev2-fixed, z-index 20)
  el.style.top = (rowEl.offsetTop + rowEl.offsetHeight + 4) + 'px';
  container.appendChild(el);
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => el.classList.add('show'));
  else el.classList.add('show');
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 320);
  }, LIVEV2_REASON_MS);
}

/** FLIP + lift/dim/destello para una actualización con cambios. `mover` = motivo elegido */
function liveV2AnimateReorder(container, firstRects, rows, prevByName, mover) {
  if (typeof liveV2Api === 'undefined') return;
  const elByName = {};
  const lastRects = {};
  container.querySelectorAll('[data-livev2-row]').forEach(el => {
    const name = el.getAttribute('data-livev2-row');
    elByName[name] = el;
    lastRects[name] = el.getBoundingClientRect();
  });
  const deltas = liveV2Api.flipDelta(firstRects, lastRects);

  const changed = [];
  let liftName = null, liftScore = 0;
  for (const r of rows) {
    const p = prevByName ? prevByName[r.name] : null;
    const rankDelta = p ? p.rank - r.rank : 0;
    const pointsDelta = p ? r.livePoints - p.livePoints : 0;
    if (rankDelta !== 0 || pointsDelta !== 0) changed.push({ name: r.name, rankDelta, pointsDelta });
    if (rankDelta > liftScore) { liftScore = rankDelta; liftName = r.name; }
  }
  if (!changed.length) return;

  const spotlight = (mover && mover.name) || liftName;

  // Cancela el settle de una animación anterior: evita que un closure viejo retire
  // clases/transform de esta nueva animación.
  if (_liveV2SettleTimer) { clearTimeout(_liveV2SettleTimer); _liveV2SettleTimer = null; }

  // FIRST→invert: colocar cada fila movida en su posición previa, sin transición
  const flying = [];
  for (const name of Object.keys(lastRects)) {
    const el = elByName[name];
    const inner = el && el.querySelector('.livev2-inner');
    if (!inner) continue;
    const dy = deltas[name] || 0;
    if (dy) {
      inner.style.transition = 'none';
      inner.style.transform = `translateY(${dy}px)`;
      flying.push({ inner });
    }
  }
  void container.offsetHeight; // forzar reflow

  // clases de estado: dim al contenedor, mv a la protagonista, lift a la que sube, fu/fd destello
  container.classList.add('dim');
  for (const c of changed) {
    const el = elByName[c.name];
    const inner = el && el.querySelector('.livev2-inner');
    if (!inner) continue;
    // `.mv` exime de `.dim`: tanto la protagonista como la fila que se eleva (.lift)
    if (c.name === spotlight || c.name === liftName) el.classList.add('mv');
    if (c.name === liftName) inner.classList.add('lift');
    if (c.rankDelta > 0 || (c.rankDelta === 0 && c.pointsDelta > 0)) inner.classList.add('fu');
    else if (c.rankDelta < 0 || (c.rankDelta === 0 && c.pointsDelta < 0)) inner.classList.add('fd');
  }

  // LAST→play: animar a destino con la curva de vuelo
  const flight = `transform ${LIVEV2_FLIGHT_MS}ms cubic-bezier(.22,1,.36,1), box-shadow .3s, opacity .3s, background .3s`;
  for (const f of flying) {
    f.inner.style.transition = flight;
    f.inner.style.transform = '';
  }

  // settle: retirar clases y estilos inline
  _liveV2SettleTimer = setTimeout(() => {
    _liveV2SettleTimer = null;
    container.classList.remove('dim');
    for (const c of changed) {
      const el = elByName[c.name];
      if (!el) continue;
      el.classList.remove('mv');
      const inner = el.querySelector('.livev2-inner');
      if (inner) {
        inner.style.transition = '';
        inner.style.transform = '';
        inner.classList.remove('lift', 'fu', 'fd');
      }
    }
    container.querySelectorAll('.livev2-reason').forEach(el => {
      if (!el.classList.contains('show')) el.remove();
    });
  }, LIVEV2_FLIGHT_MS + 60);
}

function liveV2ApplyPointsClass(el, diff) {
  if (!el || !el.classList) return;
  const next = diff > 0 ? 'points-up' : diff < 0 ? 'points-down' : null;
  const had = el.classList.contains('points-up') || el.classList.contains('points-down');
  if (had) el.classList.remove('points-up', 'points-down');
  if (!next) return;
  if (had && el.offsetWidth != null) void el.offsetWidth;
  el.classList.add(next);
}



let _liveV2RankMoveTimer = null;

function liveV2ScheduleRankMoveExpiry() {
  if (_liveV2RankMoveTimer) {
    clearTimeout(_liveV2RankMoveTimer);
    _liveV2RankMoveTimer = null;
  }
  const st = liveV2State();
  const now = Date.now();
  const moves = st._rankMoves || {};
  let soonest = Infinity;
  for (const name of Object.keys(moves)) {
    const remaining = (moves[name].at + LIVEV2_RANK_MOVE_MS) - now;
    if (remaining <= 0) {
      delete moves[name];
      continue;
    }
    if (remaining < soonest) soonest = remaining;
  }
  if (!Number.isFinite(soonest)) return;
  _liveV2RankMoveTimer = setTimeout(() => {
    _liveV2RankMoveTimer = null;
    const t = Date.now();
    const moves = st._rankMoves || {};
    for (const name of Object.keys(moves)) {
      if (t - moves[name].at >= LIVEV2_RANK_MOVE_MS) delete moves[name];
    }
    if (typeof document === 'undefined') return;
    document.querySelectorAll('[data-livev2-row]').forEach(el => {
      const name = el.getAttribute('data-livev2-row');
      const view = liveV2RankMoveView(name, moves, t);
      const moveEl = el.querySelector('.livev2-rank-move');
      if (!moveEl) return;
      moveEl.textContent = view.text;
      moveEl.className = `livev2-rank-move ${view.cls}`;
      moveEl.setAttribute('aria-label', view.label);
    });
    liveV2ScheduleRankMoveExpiry();
  }, soonest + 20);
}

/** Actualización incremental del DOM keyed por usuario (sin re-render completo) */
function updateLiveV2Dom(rows, folded) {
  const root = document.querySelector('.resultados-scroll .livev2') || document.querySelector('.livev2');
  const container = document.getElementById('livev2-rows');
  if (!root || !container) return;

  const st = liveV2State();
  const prevByName = {};
  for (const r of (st._lastRows || [])) prevByName[r.name] = r;

  const now = Date.now();
  st._rankMoves = liveV2DetectRankMoves(rows, prevByName, st._rankMoves, now);
  for (const r of rows) {
    const prev = prevByName[r.name];
    r.pointsDiff = prev ? r.livePoints - prev.livePoints : 0;
    r.rankMove = liveV2RankMoveView(r.name, st._rankMoves, now);
  }

  // Detectar cambios de marcador (pulso + salto al frente) antes de reconstruir chips
  liveV2DetectChipChanges(folded);

  // Eventos aparecidos desde el último render (para la etiqueta de motivo)
  if (!(st._seenEventIds instanceof Set)) st._seenEventIds = new Set();
  const newEvents = [];
  for (const e of (st.events || [])) {
    const key = liveV2Api.eventKey(e);
    if (!st._seenEventIds.has(key)) {
      newEvents.push(e);
      st._seenEventIds.add(key);
    }
  }

  // Sonido: eventos nuevos (gol/estado) y cambio de MI puesto vs el poll anterior.
  liveV2PlayNewEventSounds(newEvents);
  const meRowNow = rows.find(r => r.isMe);
  liveV2PlayRankSound(meRowNow, meRowNow ? prevByName[meRowNow.name] : null);

  const reduced = liveV2PrefersReducedMotion();

  // FIRST: medir posiciones previas de cada fila (solo si vamos a animar)
  const firstRects = {};
  if (!reduced) {
    container.querySelectorAll('[data-livev2-row]').forEach(el => {
      firstRects[el.getAttribute('data-livev2-row')] = el.getBoundingClientRect();
    });
  }

  const existing = new Map();
  container.querySelectorAll('[data-livev2-row]').forEach(el => existing.set(el.getAttribute('data-livev2-row'), el));
  const present = new Set(rows.map(r => r.name));
  const countUps = [];
  let prev = null;
  for (const r of rows) {
    let el = existing.get(r.name);
    if (!el) {
      const tmp = document.createElement('div');
      tmp.innerHTML = liveV2RowHtml(r).trim();
      el = tmp.firstElementChild;
    } else {
      el.querySelector('.livev2-rank').textContent = r.rank;
      const ptsEl = el.querySelector('.livev2-pts');
      const prevPts = prevByName[r.name] ? prevByName[r.name].livePoints : null;
      if (!reduced && prevPts != null && prevPts !== r.livePoints) {
        ptsEl.textContent = prevPts;
        countUps.push({ el: ptsEl, from: prevPts, to: r.livePoints });
      } else {
        ptsEl.textContent = r.livePoints;
      }
      const moveEl = el.querySelector('.livev2-rank-move');
      if (moveEl) {
        moveEl.textContent = r.rankMove.text;
        moveEl.className = `livev2-rank-move ${r.rankMove.cls}`;
        moveEl.setAttribute('aria-label', r.rankMove.label);
      }
      const diffEl = el.querySelector('.livev2-pts-diff');
      if (diffEl) {
        diffEl.textContent = liveV2PointsDiffText(r.pointsDiff);
        diffEl.className = `livev2-pts-diff ${liveV2PointsDiffClass(r.pointsDiff)}`;
        diffEl.setAttribute('aria-label', liveV2PointsDiffLabel(r.pointsDiff));
      }
      liveV2ApplyPointsClass(el, r.pointsDiff);
      el.classList.toggle('me', !!r.isMe);
      el.setAttribute('aria-label', liveV2RowAriaLabel(r));
    }
    if (prev) {
      if (prev.nextElementSibling !== el) container.insertBefore(el, prev.nextElementSibling);
    } else if (container.firstElementChild !== el) {
      container.insertBefore(el, container.firstElementChild);
    }
    prev = el;
  }
  for (const [name, el] of existing) { if (!present.has(name)) el.remove(); }

  const breakdownEl = root.querySelector('#livev2-breakdown');
  if (breakdownEl) {
    const segEl = breakdownEl.querySelector('.livev2-viewseg');
    breakdownEl.innerHTML = liveV2HeaderBreakdownHtml(liveV2HeaderBreakdown(folded));
    if (segEl) breakdownEl.appendChild(segEl);
  }
  updateLiveV2ViewChrome(root, folded);

  // Celdas: parche por clave (solo se crean/eliminan nodos al cambiar el conjunto)
  updateLiveV2Chips(root, folded);
  liveV2EnqueueChipEvents(newEvents);
  updateLiveV2Badge(root);
  updateLiveV2SoundToggle(root);

  // Motivo del cambio (fila protagonista) + animación "elevar 3D"
  const mover = liveV2MoverReason(rows, prevByName, newEvents);
  if (!reduced && Object.keys(firstRects).length) {
    liveV2AnimateReorder(container, firstRects, rows, prevByName, mover);
  }
  for (const c of countUps) liveV2CountUp(c.el, c.from, c.to, LIVEV2_FLIGHT_MS);
  if (mover) {
    let rowEl = null;
    container.querySelectorAll('[data-livev2-row]').forEach(el => {
      if (el.getAttribute('data-livev2-row') === mover.name) rowEl = el;
    });
    liveV2ShowReason(container, rowEl, mover);
  }

  liveV2ScheduleRankMoveExpiry();
  st._lastRows = liveV2Snapshot(rows);
  refreshLiveV2MatchModal();
  refreshLiveV2PlayerModal();
}

// Fuera de la ventana de un partido no se pide nada al servidor. Dentro de la
// ventana se sigue sondeando aunque aún no haya eventos LIVE (arranque del scraper).
const LIVEV2_KICKOFF_WINDOW_MS = 3.5 * 60 * 60 * 1000;
const LIVEV2_PRE_KICKOFF_MS = 15 * 60 * 1000;

/** true si hay que sondear: full pendiente, partido en juego o dentro de los 15 min previos al kickoff (ventana del scraper). */
function liveV2ShouldPoll(folded, now) {
  // Solo en local con ?liveSim=1: el simulador no está en la ventana del calendario,
  // así que se permite el poll continuo para poder probar el Live.
  if (typeof window !== 'undefined' && window.location
    && liveV2Api && typeof liveV2Api.wantSimSource === 'function'
    && liveV2Api.wantSimSource(window.location.search, window.location.hostname)) return true;
  if (liveV2State()._needFull) return true;
  if (liveV2HasInPlay(folded)) return true;
  const at = now == null ? Date.now() : now;
  return (AppState.matches || []).some(m => {
    if (!isFinite(m.fechaTs)) return false;
    const state = folded && folded.states ? folded.states[String(m.id)] : null;
    if (state && state.status === 'FT') return false;
    const kickoff = m.fechaTs * 1000;
    return kickoff <= at + LIVEV2_PRE_KICKOFF_MS && kickoff >= at - LIVEV2_KICKOFF_WINDOW_MS;
  });
}

function liveV2CountdownState(elapsedMs, intervalMs, opts = {}) {
  const total = Math.max(1, intervalMs || 1);
  const elapsed = Math.max(0, elapsedMs || 0);
  const remaining = Math.max(0, total - elapsed);
  const seconds = Math.ceil(remaining / 1000);
  const progress = Math.max(0, Math.min(1, remaining / total));
  if (opts.paused) return { seconds: 0, progress: 0, label: '—', polling: false, paused: true };
  if (opts.polling) return { seconds, progress, label: '…', polling: true, paused: false };
  return { seconds, progress, label: `${seconds}s`, polling: false, paused: false };
}

const LIVEV2_COUNTDOWN_RADIUS = 8;

function liveV2CountdownHtml() {
  const r = LIVEV2_COUNTDOWN_RADIUS;
  const c = 2 * Math.PI * r;
  return `<span class="livev2-countdown" id="livev2-countdown" role="status" aria-live="off" aria-label="Próxima actualización">`
    + `<svg viewBox="0 0 20 20" aria-hidden="true">`
    + `<circle class="livev2-countdown-track" cx="10" cy="10" r="${r}"></circle>`
    + `<circle class="livev2-countdown-progress" cx="10" cy="10" r="${r}" stroke-dasharray="${c}" stroke-dashoffset="0"></circle>`
    + `</svg><span class="livev2-countdown-num">—</span></span>`;
}

let _liveV2CountdownTimer = null;
let _liveV2CountdownStart = 0;
let _liveV2CountdownPaused = false;

function liveV2UpdateCountdown() {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('livev2-countdown');
  if (!el) return;
  const st = liveV2State();
  const intervalMs = (AppState.liveRefreshSecs || 60) * 1000;
  const state = liveV2CountdownState(Date.now() - _liveV2CountdownStart, intervalMs,
    { polling: st.polling, paused: _liveV2CountdownPaused || !!st.error });
  const num = el.querySelector('.livev2-countdown-num');
  const prog = el.querySelector('.livev2-countdown-progress');
  if (num) num.textContent = state.label;
  if (prog) prog.style.strokeDashoffset = String(2 * Math.PI * LIVEV2_COUNTDOWN_RADIUS * (1 - state.progress));
  el.classList.toggle('paused', state.paused);
  el.classList.toggle('polling', state.polling);
  el.setAttribute('aria-label', state.paused
    ? 'Actualización en pausa'
    : `Próxima actualización en ${state.seconds} segundos`);
}

let _liveV2PollTimer = null;
let _liveV2VisHandler = null;

function stopLiveV2Polling() {
  if (_liveV2PollTimer) { clearInterval(_liveV2PollTimer); _liveV2PollTimer = null; }
  if (_liveV2CountdownTimer) { clearInterval(_liveV2CountdownTimer); _liveV2CountdownTimer = null; }
  if (_liveV2RankMoveTimer) { clearTimeout(_liveV2RankMoveTimer); _liveV2RankMoveTimer = null; }
  if (_liveV2VisHandler && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', _liveV2VisHandler);
    _liveV2VisHandler = null;
  }
  closeLiveV2MatchModal();
  liveV2ClearChipEvents();
}

function startLiveV2Polling(folded) {
  stopLiveV2Polling();
  const total = AppState.liveRefreshSecs || 60;
  const snap = folded || liveV2Folded();
  _liveV2CountdownStart = Date.now();
  _liveV2CountdownPaused = !liveV2ShouldPoll(snap);
  _liveV2CountdownTimer = setInterval(liveV2UpdateCountdown, 1000);
  liveV2UpdateCountdown();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(liveV2UpdateCountdown);
  else setTimeout(liveV2UpdateCountdown, 0);
  if (typeof document !== 'undefined') {
    const onVis = () => {
      if (document.visibilityState !== 'visible') {
        _liveV2CountdownPaused = true;
        liveV2UpdateCountdown();
        return;
      }
      if (AppState.resultadosTab === 'live') {
        _liveV2CountdownStart = Date.now();
        _liveV2CountdownPaused = false;
        if (!liveV2ShouldPoll(liveV2Folded())) { // respeta la ventana de partido
          _liveV2CountdownPaused = true;
          liveV2UpdateCountdown();
          return;
        }
        liveV2UpdateCountdown();
        const st = liveV2State();
        st._seenEventIds = new Set((st.events || []).map(e => liveV2Api.eventKey(e)));
        st._seedOnFull = true;
        st._needFull = true; // al volver a visible se resincroniza con un full
        pollLiveV2();
      }
    };
    _liveV2VisHandler = onVis;
    document.addEventListener('visibilitychange', onVis);
  }
  _liveV2PollTimer = setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      _liveV2CountdownPaused = true;
      liveV2UpdateCountdown();
      return;
    }
    if (AppState.resultadosTab !== 'live') { stopLiveV2Polling(); return; }
    if (!liveV2ShouldPoll(liveV2Folded())) { // sin partidos en juego, no poll
      _liveV2CountdownPaused = true;
      liveV2UpdateCountdown();
      return;
    }
    _liveV2CountdownStart = Date.now();
    _liveV2CountdownPaused = false;
    pollLiveV2();
  }, total * 1000);
}

/** Poll en segundo plano: delta de eventos + render incremental (no recarga la página) */
async function pollLiveV2() {
  const st = liveV2State();
  if (st.polling || AppState.resultadosTab !== 'live') return;
  st.polling = true;
  _liveV2CountdownStart = Date.now();
  _liveV2CountdownPaused = false;
  liveV2UpdateCountdown();
  updateLiveV2RetryState();
  try {
    const prevRanks = {};
    for (const r of (st._lastRows || [])) prevRanks[r.name] = r.rank;
    st.prevRanks = prevRanks;
    const forceFull = !st.serverTime || !st.events.length || !!st._needFull
      || (Date.now() - (st._fullAt || 0) > 10 * 60 * 1000);
    await fetchLiveEvents(forceFull);
    await fetchLiveSnapshots();
    // Estado antes del render: el badge debe reflejar ya este poll, no el anterior.
    Object.assign(st, liveV2NextPollState(st, true, Date.now()));
    const folded = liveV2Folded();
    const rows = liveV2Rows(folded);
    updateLiveV2Dom(rows, folded); // actualiza st._lastRows tras comparar/anima
  } catch (e) {
    Object.assign(st, liveV2NextPollState(st, false));
    updateLiveV2Badge(); // error visible de inmediato (y botón de reintento)
  } finally {
    st.polling = false;
    liveV2UpdateCountdown();
    updateLiveV2RetryState();
  }
}

/** Render del subtab Live v2 (fetch + fold + poll). Devuelve el HTML de layout A. */
async function renderLiveV2Tab() {
  stopLiveV2Polling();
  const st = liveV2State();
  // La entrada es autoritativa si el full es viejo (o falta): así se descartan
  // eventos de ejecuciones anteriores aunque el delta no los elimine.
  const forceFull = liveV2ShouldFullOnEntry(st);
  try {
    await fetchLiveEvents(forceFull);
    st.error = null;
  } catch (e) { st.error = true; /* sin eventos disponibles */ }
  await fetchLiveSnapshots();
  const folded = liveV2Folded();
  liveV2DetectChipChanges(folded);
  st.prevRanks = null;
  const rows = liveV2Rows(folded);
  const now = Date.now();
  for (const r of rows) {
    r.pointsDiff = 0;
    r.rankMove = liveV2RankMoveView(r.name, st._rankMoves, now);
  }
  st._lastRows = liveV2Snapshot(rows);
  st._seenEventIds = new Set((st.events || []).map(e => liveV2Api.eventKey(e)));
  if (AppState.resultadosTab === 'live') startLiveV2Polling(folded);
  return renderLiveV2Html(rows, folded);
}

  const api = {
    init,
    liveV2CurrentRoundKey,
    liveV2JornadaOfficial,
    liveV2ViewMode,
    liveV2SectionTitle,
    liveV2ViewSegHtml,
    liveV2SetView,
    bindLiveV2Views,
    updateLiveV2ViewChrome,
    renderLiveV2Html,
    updateLiveV2Dom,
    renderLiveV2Tab,
    pollLiveV2,
    startLiveV2Polling,
    stopLiveV2Polling,
    bindLiveV2SoundToggle,
    bindLiveV2Fullscreen,
    enterLiveV2Fullscreen,
    exitLiveV2Fullscreen,
    liveV2SkeletonHtml,
    liveV2ShowReason,
    liveV2State,
    liveV2Folded,
    liveV2Rows,
    liveV2ChipLabel,
    liveV2OrderedStateEntries,
    liveV2HasInPlay,
    liveV2ShouldPoll,
    liveV2FeedCtxById,
    updateLiveV2Chips,
    liveV2MoverReason,
    liveV2StatusBadge,
    liveV2NextPollState,
    fetchLiveEvents,
    liveV2ShouldFullOnEntry,
    fetchLiveSnapshots,
    liveV2ObservedMinute,
    liveV2ChipData,
    retryLiveV2,
    liveV2ScheduleChipGlowTimers,
    liveV2ChipPulseState,
    liveV2DetectChipChanges,
    unlockLiveAudio,
    liveV2CacheKey,
    liveV2CacheDay,
    liveV2CacheIsFresh,
    purgeLiveV2Caches,
    purgeLiveV2CacheKeys,
    liveV2TrimCacheEvents,
    saveLiveV2Cache,
    liveV2EventDeltas,
    liveV2StatusWhistleCount,
    liveV2PlayNewEventSounds,
    liveV2ChipEventText,
    liveV2ChipSoundKind,
    liveV2AppendChipViews,
    liveV2EnqueueChipEvents,
    liveV2StartNextChipEvent,
    liveV2ClearChipEvents,
    liveV2PlayChipEventSound,
    liveV2TopContributions,
    liveV2ReasonLine,
    liveV2ReasonHtml,
    liveV2CountdownState,
    liveV2CountdownHtml,
    liveV2DetectRankMoves,
    liveV2RankMoveView,
    liveV2RowHtml,
    liveV2RowAriaLabel,
    liveV2PointsDiffClass,
    liveV2RowPointsClass,
    liveV2PointsDiffText,
    liveV2PointsDiffLabel,
    liveV2ApplyPointsClass,
    liveV2HeaderBreakdown,
    liveV2PlayerMatches,
    liveV2PlayerSummary,
    liveV2HeaderBreakdownHtml,
    liveV2MatchBreakdown,
    liveV2MatchModalHtml,
    liveV2PlayerMatchHtml,
    liveV2PlayerModalHtml,
    liveV2ToggleMatchEvents,
    liveV2ChipEventId,
    bindLiveV2Chips,
    bindLiveV2Rows,
    openLiveV2MatchModal,
    closeLiveV2MatchModal,
    refreshLiveV2MatchModal,
    openLiveV2PlayerModal,
    closeLiveV2PlayerModal,
    refreshLiveV2PlayerModal,
  };

  global.liveV2Ui = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
