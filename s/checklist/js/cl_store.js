/* ── 체크리스트: 저장 데이터 ──
 * localStorage 'maple_util_checklist'        = 보드 · 카드 · 항목 · 배치
 *   { version, activeBoard, boards: [{ id, name, cards: [{ id, type, title, color, reset, auto, x, y, w, h, items: [항목] }] }] }
 *   auto: 자동초기화를 켠 시각(ms, 꺼짐 = null)
 *   resetDate: 초기화 주기가 지정일(once)일 때 그날 0시(한국 시간)에 한 번만 초기화, 'YYYY-MM-DD' (없으면 null)
 *   항목: 체크형 { id, type: 'check', text } / 숫자형 { id, type: 'count', text, max }
 * localStorage 'maple_util_checklist_checks' = 체크 상태 (배치와 따로 저장)
 *   { [카드 id]: { resetAt: 마지막으로 초기화 버튼 누른 시각(ms, 없으면 null), done: { [항목 id]: 체크형 true / 숫자형 입력한 수 } } }
 *   숫자형은 입력한 수가 max 이상이면 완료
 * 초기화: 카드마다 초기화 버튼을 누르면 그 카드의 체크를 비우고 resetAt 기록
 *   자동초기화(auto)가 켜진 카드는 마지막 초기화 · 켠 시각 중 늦은 쪽이 현재 주기 시작(reset.js periodStartAt)보다
 *   이르면 초기화 (페이지 열 때 · 탭으로 돌아올 때 · 30초마다 확인 → 페이지를 닫아 둔 동안 지난 초기화도 처리)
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
        monthly: { name: '월간', desc: '매월 말일 24:00 (한국 시간)' },
        once: { name: '지정일', desc: '고른 날짜 00:00 (한국 시간)에 한 번만' },
    };

    const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

    // 'YYYY-MM-DD' 그날 0시(한국 시간) → ms, 형식이 틀리면 null
    function dateAt(date) {
        if (typeof date !== 'string' || !DATE_RE.test(date)) return null;
        const ms = new Date(date + 'T00:00:00+09:00').getTime();
        return Number.isFinite(ms) ? ms : null;
    }

    // 내일 날짜 (한국 시간) 'YYYY-MM-DD': 지정일을 처음 고를 때 기본값
    function tomorrow() {
        return new Date(Date.now() + 9 * 3600000 + 86400000).toISOString().slice(0, 10);
    }

    // 다음 초기화 시각(ms), 없으면 null (지정일이 지났거나 날짜 없음)
    function nextResetAt(card) {
        if (card.reset !== 'once') return Reset.nextReset(card.reset).getTime();
        const at = dateAt(card.resetDate);
        return at && at > Date.now() ? at : null;
    }

    // 가장 최근 초기화 시각(ms), 없으면 0 (지정일이 아직 안 옴)
    function periodStartAt(card) {
        if (card.reset !== 'once') return Reset.periodStartAt(card.reset);
        const at = dateAt(card.resetDate);
        return at && at <= Date.now() ? at : 0;
    }

    const MAX_DIGITS = 3;        // 숫자형 입력 · 최대치 자릿수 (1 ~ 999)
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
            id: newId(), type: 'list', title: '', color: 'gold', reset: 'daily', auto: null,
            ...ClLayout.freeSlot(cards, 4, 7),
            items: [],
        };
    }

    // 1 이상 정수 (999 넘으면 999로), 아니면 fallback
    function count(v, fallback) {
        return Number.isInteger(v) && v >= 1 ? Math.min(v, 10 ** MAX_DIGITS - 1) : fallback;
    }

    function normalizeItem(i, id) {
        const item = { id, type: i.type === 'count' ? 'count' : 'check', text: text(i.text, 200) };
        if (item.type === 'count') item.max = count(i.max, DEFAULT_MAX);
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
                reset: has(RESETS, c.reset) ? c.reset : 'thu',   // 없어진 종류(초기화 없음 · 다른 요일)는 주간으로
                auto: Number.isInteger(c.auto) && c.auto > 0 ? c.auto : null,
                resetDate: dateAt(c.resetDate) ? c.resetDate : null,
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
                if (ok) done[i.id] = ok;
            });
            const at = src.resetAt;
            checks[c.id] = { resetAt: Number.isInteger(at) && at > 0 ? at : null, done };   // 예전 저장값(period)은 버림
        }));
        return checks;
    }

    const entryOf = (checks, card) => checks[card.id] = checks[card.id] || { resetAt: null, done: {} };

    // 초기화 버튼: 체크를 비우고 누른 시각 기록
    function resetCard(checks, card) {
        checks[card.id] = { resetAt: Date.now(), done: {} };
    }

    const resetAtOf = (checks, card) => (checks[card.id] && checks[card.id].resetAt) || null;

    // 자동초기화 켜기 · 끄기, 주기 · 지정일을 바꿀 때도 켠 시각을 새로 (지난 주기 기준으로 바로 비우지 않게)
    function setAuto(card, on) {
        card.auto = on ? Date.now() : null;
    }

    // 자동초기화가 켜진 카드 중 주기가 지난 카드의 체크를 비움 (모든 보드). 비운 카드가 있으면 true
    function autoReset(state, checks) {
        let changed = false;
        state.boards.forEach((b) => b.cards.forEach((c) => {
            if (!c.auto) return;
            const last = Math.max(c.auto, resetAtOf(checks, c) || 0);
            if (last < periodStartAt(c)) {
                resetCard(checks, c);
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
        const e = entryOf(checks, card);
        if (value) e.done[itemId] = value;
        else delete e.done[itemId];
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
        return { state, checks };
    }

    const toBackup = (state, checks) => JSON.stringify({ app: APP, version: VERSION, state, checks }, null, 2);

    // 백업 파일 글자 → { state, checks }, 체크리스트 백업이 아니면 null (JSON 오류는 throw)
    function fromBackup(str) {
        const data = JSON.parse(str.charCodeAt(0) === 0xFEFF ? str.slice(1) : str);   // 0xFEFF: 파일 맨 앞 BOM
        if (!isObj(data) || data.app !== APP || !isObj(data.state) || !Array.isArray(data.state.boards)) return null;
        const state = normalizeState(data.state);
        const checks = normalizeChecks(data.checks, state);
        return { state, checks };
    }

    window.ClStore = {
        KEY, CHECKS_KEY, COLORS, RESETS, MAX_DIGITS,
        dateAt, tomorrow, nextResetAt,
        newItem, newBoard, newCard, load,
        saveState: (state) => write(KEY, state),
        saveChecks: (checks) => write(CHECKS_KEY, checks),
        valueOf, isDone, setValue, resetCard, resetAtOf, setAuto, autoReset, toBackup, fromBackup,
    };
})();
