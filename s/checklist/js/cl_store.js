/* ── 체크리스트: 저장 데이터 ──
 * localStorage 'maple_util_checklist'        = 보드 · 카드 · 항목 · 배치
 *   { version, activeBoard, boards: [{ id, name, cards: [{ id, type, title, color, reset, x, y, w, h, items: [항목] }] }] }
 *   항목: 체크형 { id, type: 'check', text } / 숫자형 { id, type: 'count', text, max }
 * localStorage 'maple_util_checklist_checks' = 체크 상태 (배치와 따로 저장)
 *   { [카드 id]: { period: 체크한 주기, done: { [항목 id]: 체크형 true / 숫자형 입력한 수 } } }
 *   숫자형은 입력한 수가 max 이상이면 완료
 * 초기화: period가 현재 주기(reset.js periodKey)와 다르면 그 카드의 체크를 비운다.
 */
(function () {
    const KEY = 'maple_util_checklist';
    const CHECKS_KEY = 'maple_util_checklist_checks';
    const VERSION = 1;
    const APP = 'maple_util_checklist';

    const COLORS = {
        gray: { name: '회색', css: 'var(--muted)' },
        gold: { name: '노랑', css: 'var(--accent)' },
        orange: { name: '주황', css: 'var(--accent2)' },
        red: { name: '빨강', css: 'var(--red)' },
        green: { name: '초록', css: 'var(--green)' },
        blue: { name: '파랑', css: 'var(--blue)' },
    };

    // 초기화 주기: 키는 reset.js의 종류 이름 (주간 = 수요일 24:00 = 목요일 00:00)
    const RESETS = {
        daily: { name: '일일', desc: '매일 00:00 (한국 시간)' },
        thu: { name: '주간', desc: '매주 목요일 00:00 (한국 시간)' },
    };

    const MAX_DIGITS = 6;        // 숫자형 입력 자릿수
    const LIMIT_DIGITS = 3;      // 숫자형 최대치 자릿수 (1 ~ 999)
    const DEFAULT_MAX = 10;

    const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
    const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    const list = (v) => (Array.isArray(v) ? v.filter(isObj) : []);
    const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

    function newId() {
        return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }

    // type: 'check' | 'count', max는 숫자형만
    function newItem(type, max) {
        const item = { id: newId(), type, text: '' };
        if (type === 'count') item.max = max || DEFAULT_MAX;
        return item;
    }

    const newBoard = (name) => ({ id: newId(), name, cards: [] });

    function newCard(cards) {
        return {
            id: newId(), type: 'list', title: '', color: 'gold', reset: 'daily',
            ...ClLayout.freeSlot(cards, 4, 7),
            items: [],
        };
    }

    // 1 이상 정수, 아니면 fallback
    function count(v, fallback) {
        return Number.isInteger(v) && v >= 1 && v < 10 ** MAX_DIGITS ? v : fallback;
    }

    function normalizeItem(i, id) {
        const item = { id, type: i.type === 'count' ? 'count' : 'check', text: text(i.text, 200) };
        if (item.type === 'count') item.max = Math.min(count(i.max, DEFAULT_MAX), 10 ** LIMIT_DIGITS - 1);   // 999 넘으면 999로
        return item;
    }

    // 저장 데이터 · 백업 파일을 현재 구조로 맞춤 (version 올릴 때 이곳에 변환 추가)
    function normalizeState(raw) {
        const used = new Set();
        const id = (v) => {
            const ok = typeof v === 'string' && /^[a-z0-9]{1,40}$/.test(v) && !used.has(v);
            const r = ok ? v : newId();
            used.add(r);
            return r;
        };
        const boards = list(raw && raw.boards).map((b) => {
            const cards = list(b.cards).map((c) => ({
                id: id(c.id),
                type: 'list',
                title: text(c.title, 60),
                color: has(COLORS, c.color) ? c.color : 'gold',
                reset: has(RESETS, c.reset) ? c.reset : 'thu',   // 없어진 종류(초기화 없음 · 다른 요일 · 매월)는 주간으로
                ...ClLayout.fit(c),
                items: list(c.items)
                    .map((i) => normalizeItem(i, id(i.id)))
                    .filter((i) => i.text.trim()),
            }));
            const rects = ClLayout.place(cards);
            cards.forEach((c) => Object.assign(c, rects[c.id]));
            return { id: id(b.id), name: text(b.name, 30).trim() || '보드', cards };
        });
        if (!boards.length) boards.push(newBoard('내 체크리스트'));
        const active = raw && raw.activeBoard;
        return {
            version: VERSION,
            activeBoard: boards.some((b) => b.id === active) ? active : boards[0].id,
            boards,
        };
    }

    // 없어진 카드 · 항목의 체크는 버림
    function normalizeChecks(raw, state) {
        const checks = {};
        if (!isObj(raw)) return checks;
        state.boards.forEach((b) => b.cards.forEach((c) => {
            const src = has(raw, c.id) ? raw[c.id] : null;
            if (!isObj(src) || !isObj(src.done)) return;
            const done = {};
            c.items.forEach((i) => {
                const v = has(src.done, i.id) ? src.done[i.id] : null;
                const ok = i.type === 'count' ? count(v, null) : v === true;
                if (ok) done[i.id] = v;
            });
            checks[c.id] = { period: text(src.period, 20), done };
        }));
        return checks;
    }

    const periodOf = (card) => Reset.periodKey(card.reset);

    // 주기가 지난 카드의 체크를 비움. 비운 카드가 있으면 true
    function expire(state, checks) {
        let changed = false;
        state.boards.forEach((b) => b.cards.forEach((c) => {
            const e = checks[c.id];
            if (e && e.period !== periodOf(c)) {
                delete checks[c.id];
                changed = true;
            }
        }));
        return changed;
    }

    // 저장된 값: 체크형 true, 숫자형 입력한 수, 없으면 null
    const valueOf = (checks, card, item) => (checks[card.id] && checks[card.id].done[item.id]) || null;

    function isDone(checks, card, item) {
        const v = valueOf(checks, card, item);
        return item.type === 'count' ? v !== null && v >= item.max : v === true;
    }

    // value가 비었으면(false · 0 · null) 지움
    function setValue(checks, card, itemId, value) {
        const e = checks[card.id] = checks[card.id] || { period: periodOf(card), done: {} };
        if (value) e.done[itemId] = value;
        else delete e.done[itemId];
    }

    // 주기를 바꿔도 지금 체크는 유지 (새 주기가 끝날 때 비움)
    function setReset(checks, card, reset) {
        card.reset = reset;
        if (checks[card.id]) checks[card.id].period = periodOf(card);
    }

    function read(key) {
        try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
    }

    function write(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
            return true;
        } catch (e) {
            return false;
        }
    }

    function load() {
        const state = normalizeState(read(KEY));
        const checks = normalizeChecks(read(CHECKS_KEY), state);
        expire(state, checks);
        return { state, checks };
    }

    const toBackup = (state, checks) => JSON.stringify({ app: APP, version: VERSION, state, checks }, null, 2);

    // 백업 파일 글자 → { state, checks }, 체크리스트 백업이 아니면 null (JSON 오류는 throw)
    function fromBackup(str) {
        const data = JSON.parse(str.charCodeAt(0) === 0xFEFF ? str.slice(1) : str);   // 0xFEFF: 파일 맨 앞 BOM
        if (!isObj(data) || data.app !== APP || !isObj(data.state) || !Array.isArray(data.state.boards)) return null;
        const state = normalizeState(data.state);
        const checks = normalizeChecks(data.checks, state);
        expire(state, checks);
        return { state, checks };
    }

    window.ClStore = {
        KEY, CHECKS_KEY, COLORS, RESETS, MAX_DIGITS, LIMIT_DIGITS,
        newItem, newBoard, newCard, load,
        saveState: (state) => write(KEY, state),
        saveChecks: (checks) => write(CHECKS_KEY, checks),
        expire, valueOf, isDone, setValue, setReset, toBackup, fromBackup,
    };
})();
