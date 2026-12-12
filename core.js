/* Scheduling and portable progress. A revision of a card only has one graded
   first pass per local calendar day. A failed first pass owns a single retry. */
(function (root) {
  'use strict';
  const DAY = 86400000;
  const APP = 'fangge-cards';
  const KEY = APP + '-v2';
  const LEGACY = APP + '-v1';
  const DAILY = APP + '-daily';
  const SAFETY = APP + '-safety';
  const MODES = ['read', 'reverse', 'listen', 'spell'];
  const FILTERS = ['all', 'advanced', 'core', 'original'];
  const GRADES = ['wrong', 'fuzzy', 'know'];
  const defaults = () => ({ limit: 20, filter: 'all', mode: 'read' });
  const uid = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  const day = (date = new Date()) => Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY);
  const dateOf = n => new Date(n * DAY + 12 * 3600000);
  const clone = x => JSON.parse(JSON.stringify(x));
  const plain = o => !!o && typeof o === 'object' && !Array.isArray(o);
  const int = (v, max = 1e7) => Number.isSafeInteger(v) && v >= 0 && v <= max;
  const emptyDay = () => ({ fresh: 0, wrong: 0, fuzzy: 0, know: 0, extra: 0, retries: 0 });
  const total = d => d.know + d.fuzzy + d.wrong;
  const blank = () => ({ app: APP, version: 2, epoch: uid(), revision: 0,
    settings: defaults(), decks: {}, days: {}, skipped: [], updated: 0 });
  function check(test, msg = '备份格式有误，未修改本机记录') {
    if (!test) throw new Error(msg);
  }
  function catalog(data) {
    const byWord = new Map(), groups = new Map(), all = [];
    const core = new Set(data.core);
    for (const d of data.decks) {
      check(!groups.has(d.id));
      groups.set(d.id, d);
      for (const c of d.cards) {
        check(!byWord.has(c.w));
        c.deckId = d.id;
        c.series = d.id.startsWith('cet6-advanced-') ? 'advanced' :
          d.id.startsWith('cet6-core-') ? 'core' : 'original';
        c.core = core.has(c.w.toLowerCase());
        byWord.set(c.w, c);
        all.push(c);
      }
    }
    const order = new Map([...data.adv, ...data.core].map((w, i) => [w, i]));
    const priority = c => order.get(c.w.toLowerCase()) ?? Infinity;
    const ranked = all.slice().sort((a, b) => priority(a) - priority(b));
    return { all, ranked, groups, byWord };
  }
  const get = (db, c) => db.decks[c.deckId]?.[c.w];
  const count = db => Object.values(db.decks).reduce((sum, d) => sum + Object.keys(d).length, 0);
  function set(db, c, value) {
    if (value) (db.decks[c.deckId] ||= {})[c.w] = value;
    else if (db.decks[c.deckId]) delete db.decks[c.deckId][c.w];
  }
  function validSettings(s) {
    return plain(s) && int(s.limit, 100) && FILTERS.includes(s.filter) && MODES.includes(s.mode);
  }
  function parse(raw, cat, { legacy = false, internal = false, now = new Date() } = {}) {
    let src;
    try { src = JSON.parse(raw); } catch { throw new Error('无法识别此文件，请选择方格记忆卡导出的 JSON'); }
    check(plain(src));
    if (legacy) {
      if (!('decks' in src) && !Object.keys(src).length) return blank();
      check(!src.app || src.app === APP);
    } else check(src.app === APP && [1, 2].includes(src.version), '应用或版本不匹配，未覆盖本机进度');
    check(plain(src.decks));
    const db = blank();
    const v1 = legacy || src.version === 1;
    // An old date is an absolute UTC day. Translate its boundary once on migration.
    const shift = day(now) - Math.floor(now.getTime() / DAY);
    for (const [id, rows] of Object.entries(src.decks)) {
      check(cat.groups.has(id) && plain(rows), '存在不匹配的分组，已取消导入');
      for (const [w, v] of Object.entries(rows)) {
        const c = cat.byWord.get(w);
        check(c && c.deckId === id, '词条与分组不匹配，未覆盖本机进度');
        check(plain(v) && int(v.seen) && v.seen > 0 && int(v.lapse, v.seen) &&
          int(v.iv, 99999999) && int(v.due, 99999999));
        const st = { seen: v.seen, lapse: v.lapse, iv: v.iv, due: v.due + (v1 ? shift : 0),
          misses: v.lapse, lastMiss: 0, last: 0, first: 0, grade: '', streak: 0, pending: false };
        if (!v1) {
          check(int(v.misses, v.seen) && v.misses >= v.lapse && int(v.lastMiss) &&
            int(v.last) && int(v.first) && int(v.streak, v.seen) &&
            [...GRADES, ''].includes(v.grade) && typeof v.pending === 'boolean');
          for (const k of ['misses', 'lastMiss', 'last', 'first', 'grade', 'streak', 'pending']) st[k] = v[k];
        }
        set(db, c, st);
      }
    }
    if (!v1) {
      check(validSettings(src.settings) && plain(src.days) && Array.isArray(src.skipped));
      const { mode, limit, filter } = src.settings;
      db.settings = { mode, limit, filter };
      for (const [k, row] of Object.entries(src.days)) {
        check(/^\d{1,7}$/.test(k) && plain(row));
        const stats = emptyDay();
        for (const f of Object.keys(stats)) {
          check(int(row[f], cat.all.length + 100));
          stats[f] = row[f];
        }
        check(stats.fresh <= total(stats));
        db.days[k] = stats;
      }
      check(src.skipped.every(w => cat.byWord.has(w)));
      db.skipped = [...new Set(src.skipped)];
      if (int(src.updated, 8640000000000000)) db.updated=src.updated;
      if (internal) {
        check(typeof src.epoch === 'string' && int(src.revision, Number.MAX_SAFE_INTEGER) && int(src.updated, Number.MAX_SAFE_INTEGER));
        db.epoch = src.epoch;
        db.revision = src.revision;
        db.updated = src.updated;
      }
    }
    if (!internal) check(count(db) > 0 || db.skipped.length > 0, '没有匹配的学习记录，未覆盖本机进度');
    return db;
  }
  function build(cat, db, today, deckId = null) {
    const stats = db.days[today] || emptyDay();
    const box = [], due = [], retry = [], pool = [], skip = new Set(db.skipped);
    const { filter, limit } = db.settings;
    for (const c of deckId ? cat.groups.get(deckId).cards : cat.ranked) {
      if (skip.has(c.w)) continue;
      const st = get(db, c);
      if (!st) {
        if (deckId || filter === 'all' || (filter === 'core' ? c.core : filter === c.series)) pool.push(c);
      } else if (st.last === today && st.pending) retry.push(c);
      else if (st.due <= today && st.last !== today) (st.lapse ? box : due).push(c);
    }
    const oldest = (a,b) => get(db,a).due - get(db,b).due || get(db,b).lapse - get(db,a).lapse;
    box.sort(oldest);
    due.sort(oldest);
    const target = limit + stats.extra;
    const fresh = deckId ? pool : pool.slice(0, Math.max(0, target - stats.fresh));
    const wrong = deckId ? box : box.slice(0, 10);
    const queue = [...retry, ...wrong, ...due, ...fresh];
    return { queue, retry, wrong, due, fresh, target, stats, left: pool.length,
      wrongCount: box.length, dueCount: retry.length + box.length + due.length };
  }
  // Practice sessions never call this function. A hesitant answer shortens a
  // long interval. Only a spaced, confident recall earns an increase.
  function grade(db, c, k, today) {
    check(GRADES.includes(k));
    const prev = get(db, c);
    const retry = !!prev && prev.last === today && prev.pending;
    check(!prev || retry || (prev.last !== today && prev.due <= today), '这张卡已评过，已保留原进度');
    const st = prev ? { ...prev } : { iv: 0, seen: 0, lapse: 0, misses: 0,
      streak: 0, lastMiss: 0, first: today };
    const d = db.days[today] ||= emptyDay();
    if (retry) d.retries++;
    else {
      d[k]++;
      if (!prev) d.fresh++;
    }
    st.last = today;
    st.seen++;
    st.grade = k;
    st.pending = k === 'wrong' && !retry;
    if (k === 'wrong') {
      st.misses++;
      st.lapse++;
      st.lastMiss = today;
      st.iv = retry ? 1 : 0;
      st.streak = 0;
    } else if (k === 'fuzzy') {
      st.iv = retry ? 1 : Math.min(7, Math.max(1, Math.round(st.iv * 0.55)));
      st.streak = 0;
    } else {
      const factor = 2.15 + Math.min(st.streak, 3) * 0.1 - Math.min(st.lapse, 4) * 0.2;
      st.iv = !prev ? 3 : retry ? 2 : Math.min(180, Math.max(2, Math.ceil(st.iv * factor)));
      st.lapse = 0;
      st.streak = retry ? 0 : st.streak + 1;
    }
    st.due = today + st.iv;
    set(db, c, st);
    return { st, retry, fresh: !prev };
  }
  function undoGrade(db, c, record) {
    const { before, after, today, retry, k } = record;
    check(same(get(db, c), after), '这张卡已在别处更新，不能撤销');
    const d = db.days[today];
    check(d && (retry ? d.retries : d[k]) > 0);
    if (retry) d.retries--;
    else {
      d[k]--;
      if (!before) d.fresh--;
    }
    if (!total(d) && !d.extra && !d.retries) delete db.days[today];
    set(db, c, before);
  }
  const same = (a,b) => a === b || !!(a && b && Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every(k => a[k] === b[k]));
  const portable = db => JSON.stringify({ ...db, exportedAt: new Date().toISOString() }, null, 2);
  function repository(cat, disk, locks, notify = () => {}) {
    let current, saved, temporary = false, invalid = false, badSource;
    const fail = () => { temporary = true; notify('进度仅在本页，离开前请导出备份'); };
    try {
      saved = disk.getItem(KEY);
      let old = saved == null ? disk.getItem(LEGACY) : null;
      badSource = saved ?? old;
      current = saved != null ? parse(saved, cat, { internal: true }) :
        old != null ? parse(old, cat, { internal: true, legacy: true }) : blank();
      if (saved == null) current.epoch = 'initial';
    } catch {
      current = blank();
      if (badSource != null) {
        invalid = true;
        notify('原存档异常，已保护原文件。请先备份再恢复');
      } else fail();
    }
    function refresh() {
      if (temporary || invalid) return false;
      let raw;
      try { raw=disk.getItem(KEY); }
      catch { fail(); return false; }
      if (raw === saved) return false;
      check(raw != null, '本机进度已清除，请刷新页面');
      current = parse(raw, cat, { internal: true });
      saved = raw;
      return true;
    }
    // Serialize read-modify-write across installed windows and tabs. In
    // browsers without Web Locks the mutation still starts with a fresh read.
    const locked = fn => locks?.request ? locks.request(KEY, fn) : Promise.resolve().then(fn);
    function update(change, { replace = false, expected = current.revision, epoch = current.epoch } = {}) {
      return locked(() => {
        check(!invalid || replace, '请先恢复备份，以免覆盖原存档');
        const changed = refresh();
        if (replace) check(!temporary, '浏览器无法保存，未覆盖当前进度');
        if (replace) check(!changed && expected === current.revision, '存档已更新，请重新预览');
        if (epoch !== current.epoch)
          throw new Error('存档已更换，请返回词库再试');
        const draft = clone(current);
        const next = change(draft) || draft;
        next.revision = current.revision + 1;
        next.updated = Date.now();
        if (replace) next.epoch = uid();
        const raw = JSON.stringify(next);
        if (!temporary) {
          const previous = invalid ? badSource : JSON.stringify(current);
          try {
            if (replace) {
              check(disk.getItem(KEY) === saved, '原存档已变化，请重新打开页面');
              if (invalid || count(current) || current.skipped.length) {
                disk.setItem(SAFETY, previous);
                check(disk.getItem(SAFETY) === previous);
              }
            } else if (count(current) && (!current.updated || day(new Date(current.updated)) !== day())) {
              try { disk.setItem(DAILY, previous); }
              catch { notify('自动备份失败，建议手动导出'); }
            }
            disk.setItem(KEY, raw);
            check(disk.getItem(KEY) === raw);
            saved = raw;
            invalid = false;
          } catch {
            if (replace) throw new Error('无法安全备份或保存，已取消替换');
            fail();
          }
        }
        current = next;
        return current;
      });
    }
    return { get data() { return current; }, get needsMigration() { return saved==null && !invalid && !temporary && count(current)>0; },
      get temporary() { return temporary; },
      get invalid() { return invalid; }, get raw() { return invalid ? badSource : portable(current); },
      refresh, update, backup: k => disk?.getItem(k),
      replace: (db, expected) => update(() => clone(db), { replace: true, expected }) };
  }
  const api = { day, dateOf, catalog, blank, parse, count, emptyDay, build, grade, get,
    undoGrade, repository, same, total, portable, MODES, KEY, DAILY, SAFETY, LEGACY, GRADES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Fangge = api;
})(globalThis);
