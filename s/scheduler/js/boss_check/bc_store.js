/* ── 보스 체크: 저장 데이터 (localStorage, Store 공용 'maple_util_sched_' 접두어) ──
 * state = { version, settings: { baseMinutes }, activeProfile, profiles: { [이름]: profile } }
 * profile = { level, name, job, csvName(처음 불러온 이름), ocid, bosses, rows }
 *  - bosses: { '이름|난이도': { csvRate } }  환산 붙여넣기 배율 (1인 기준)
 *  - rows: { [행 키]: { myKey, addParty, addRate, manualSec, buff } }  보스 스케줄 행마다 사용자가 바꾼 값
 *    · 행 키 = 보스컷 키, 보스컷에 없는 보스는 'api:' + API 이름|난이도
 *    · myKey: 내 배율로 고른 보스컷 키 (null = 행의 보스컷 키), addParty · addRate: 인원 × 배율 (빈칸·0 = null)
 *    · manualSec: 시간 직접입력(초, 빈칸·0 = null), 있으면 합계에 예상시간 대신 사용
 *      입력 'xx' = xx분, 'xx:xx' = xx분 xx초 / 예전 저장값 manualMin(분)은 초로 바꿔 읽음
 *    · group: 속한 묶음 id (groups의 키, 없으면 null)
 *  - groups: { [묶음 id]: { name, manualSec, folded } }  같이 가는 보스 묶음 (프로파일마다 따로)
 *    · folded: 묶음 보스 줄 접힘 (머리 줄만 표시)
 *    · color: 묶음 색 '#rrggbb' (없으면 안 쓰는 색 자동)
 *    · manualSec: 묶음시간(초, 빈칸·0 = null), 보스 합과 비교해 긴 쪽을 합계에 사용 (bc_estimate.js), 입력 형식은 rows와 같음
 *  - order: 보스 스케줄 표시 순서 '0x' + 16진수 13자리 (ORDER_SIZE개 필드)
 *    · 자리마다 기본 순서(BcLive rows 참고)의 번호, 앞자리부터 위에 표시 / 기본값 '0x0123456789abc'
 *  - 클리어 여부는 저장하지 않음 (매번 API에서 가져옴)
 * 의존: store.js, util.js, boss_check/bc_data.js
 */
(function () {
    'use strict';

    const STORE_NAME = 'boss_check';
    const API_CACHE_NAME = 'boss_check_api';        // 마지막 API 응답 (백업 파일에는 넣지 않음)
    const VERSION = 3;
    const { LIMITS } = BcData;
    const ORDER_SIZE = 13;                          // 순서 필드 수 (월간 1 + 주간 12)
    const DEFAULT_ORDER = '0x' + Array.from({ length: ORDER_SIZE }, (_, i) => i.toString(16)).join('');

    const isObject = (v) => !!v && typeof v === 'object';

    function defaultState() {
        return {
            version: VERSION,
            settings: { baseMinutes: LIMITS.DEFAULT_BASE_MINUTES },
            activeProfile: null,
            profiles: {},
        };
    }

    // 숫자 입력칸 값: 숫자만, digits자리까지, 빈칸·0은 null
    function positiveDigits(value, digits) {
        const n = Util.digitsInt(value, digits);
        return n > 0 ? n : null;
    }

    // 시간 직접입력 칸 → 초: 'xx' = xx분, 'xx:xx' = xx분 xx초 (초는 0~59)
    //  숫자만 2자리까지는 분('12' = 12분), 3~5자리면 뒤 2자리가 초: '130' = 1분 30초, '1230' = 12분 30초
    //  빈칸·0 = null, 형식이 틀리면 undefined (이전 값 유지)
    function parseManualTime(value) {
        const s = String(value ?? '').trim();
        if (s === '') return null;
        const m = s.match(/^(\d{1,3}):(\d{1,2})$/) || s.match(/^(\d{1,2})$/) || s.match(/^(\d{1,3})(\d{2})$/);
        if (!m) return undefined;
        const sec = m[2] === undefined ? 0 : parseInt(m[2], 10);
        if (sec > 59) return undefined;
        const total = parseInt(m[1], 10) * 60 + sec;
        return total > 0 ? total : null;
    }

    // 초 → 시간 직접입력 칸 표시: 초가 0이면 'xx', 아니면 'xx:ss'
    function formatManualTime(seconds) {
        if (!seconds) return '';
        const m = Math.floor(seconds / 60);
        const s = seconds % 60;
        return s ? `${m}:${String(s).padStart(2, '0')}` : String(m);
    }

    // 초 → 시간 직접입력 칸 보기 (입력 중이 아닐 때): 'xx분xx초'
    function formatManualLabel(seconds) {
        if (!seconds) return '';
        return `${Math.floor(seconds / 60)}분${String(seconds % 60).padStart(2, '0')}초`;
    }

    // 저장값 → 시간 직접입력(초): manualSec, 없으면 예전 manualMin(분) × 60
    function manualSecOf(x) {
        const sec = Number(x.manualSec);
        if (Number.isInteger(sec) && sec > 0) return sec;
        const min = positiveDigits(x.manualMin, LIMITS.MANUAL_MIN_DIGITS);
        return min ? min * 60 : null;
    }

    // 유챔: 0 이상 정수
    function champDigits(value) {
        return Util.digitsInt(value, LIMITS.CHAMP_DIGITS) || 0;
    }

    function normalizeBuff(b) {
        const x = isObject(b) ? b : {};
        return {
            spread: !!x.spread,
            champ: champDigits(x.champ || 0),
            collector: !!x.collector,
            seiram: !!x.seiram,
        };
    }

    // 이전 값(manualRate · party)은 버림
    function normalizeRow(r) {
        const x = isObject(r) ? r : {};
        return {
            myKey: typeof x.myKey === 'string' && x.myKey ? x.myKey : null,
            addParty: positiveDigits(x.addParty, LIMITS.PARTY_DIGITS),
            addRate: positiveDigits(x.addRate, LIMITS.RATE_DIGITS),
            manualSec: manualSecOf(x),
            buff: normalizeBuff(x.buff),
            group: typeof x.group === 'string' && x.group ? x.group : null,
        };
    }

    // '#rrggbb'만 (style 속성에 넣으므로 다른 값은 버림)
    function normalizeColor(c) {
        return typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null;
    }

    // 다른 묶음이 안 쓰는 첫 색 (모두 쓰면 묶음 수 순서로 돌려 씀)
    function nextGroupColor(groups) {
        const used = new Set(Object.values(groups).map((g) => g.color));
        const colors = BcData.GROUP_COLORS;
        return colors.find((c) => !used.has(c)) || colors[Object.keys(groups).length % colors.length];
    }

    function normalizeGroup(g) {
        const x = isObject(g) ? g : {};
        return {
            name: typeof x.name === 'string' ? x.name.trim() : '',
            manualSec: manualSecOf(x),
            folded: !!x.folded,
            color: normalizeColor(x.color),
        };
    }

    // 묶음 정리: 행이 하나도 없는 묶음은 지우고, 없는 묶음을 가리키는 행은 묶음 해제
    function normalizeGroups(groups, rows) {
        const used = new Set(Object.values(rows).map((r) => r.group).filter(Boolean));
        const out = Object.fromEntries(Object.entries(isObject(groups) ? groups : {})
            .filter(([id]) => used.has(id))
            .map(([id, g]) => [id, normalizeGroup(g)]));
        Object.values(out).forEach((g) => { if (!g.color) g.color = nextGroupColor(out); });
        Object.values(rows).forEach((r) => { if (r.group && !out[r.group]) r.group = null; });
        return out;
    }

    // 기본 순서 번호 목록 → 순서 문자열 (중복 · 범위 밖 제거, 빠진 번호는 뒤에 오름차순)
    function orderFrom(indices) {
        const list = [];
        indices.forEach((i) => {
            if (Number.isInteger(i) && i >= 0 && i < ORDER_SIZE && !list.includes(i)) list.push(i);
        });
        for (let i = 0; i < ORDER_SIZE; i++) if (!list.includes(i)) list.push(i);
        return '0x' + list.map((i) => i.toString(16)).join('');
    }

    // 순서 문자열 → 기본 순서 번호 목록 (잘못된 값이면 기본 순서)
    function orderIndices(order) {
        const m = /^0x([0-9a-f]+)$/i.exec(typeof order === 'string' ? order : '');
        const s = orderFrom(m ? m[1].split('').map((c) => parseInt(c, 16)) : []);
        return s.slice(2).split('').map((c) => parseInt(c, 16));
    }

    const normalizeOrder = (order) => orderFrom(orderIndices(order));

    const mapValues = (obj, fn) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, fn(v)]));

    function normalizeProfile(key, p) {
        // v1/v2 selected[] (직접 고른 보스) → rows
        const legacyRows = (Array.isArray(p.selected) ? p.selected : [])
            .filter((s) => s && s.key)
            .map((s) => [s.key, normalizeRow(s)]);
        const rows = Object.assign(Object.fromEntries(legacyRows), mapValues(p.rows || {}, normalizeRow));
        return {
            level: Number.isFinite(p.level) ? p.level : null,
            name: key,
            job: p.job || '',
            csvName: p.csvName || key,
            ocid: typeof p.ocid === 'string' && p.ocid ? p.ocid : null,
            bosses: mapValues(p.bosses || {}, (b) => ({ csvRate: b && Number.isFinite(b.csvRate) ? b.csvRate : null })),
            rows,
            groups: normalizeGroups(p.groups, rows),
            order: normalizeOrder(p.order),
        };
    }

    // 저장 데이터 · 백업 파일을 현재 구조로 맞춤 (version 올릴 때 이곳에 변환 추가)
    //  - v1/v2 → v3: selected[]의 값을 rows로 옮김, 클리어 비트는 버림 (API로 판단)
    function normalizeState(data) {
        if (!isObject(data)) return defaultState();
        const minutes = parseFloat(data.settings && data.settings.baseMinutes);
        const profiles = Object.fromEntries(Object.entries(isObject(data.profiles) ? data.profiles : {})
            .filter(([, p]) => isObject(p))
            .map(([key, p]) => [key, normalizeProfile(key, p)]));
        const active = data.activeProfile || null;
        return {
            version: VERSION,
            settings: { baseMinutes: minutes > 0 ? minutes : LIMITS.DEFAULT_BASE_MINUTES },
            activeProfile: profiles[active] ? active : Object.keys(profiles)[0] || null,
            profiles,
        };
    }

    function load() {
        return normalizeState(Store.load(STORE_NAME, null));
    }

    // 성공하면 true (저장 공간 부족 · 사생활 보호 모드면 false)
    function save(state) {
        return Store.save(STORE_NAME, state);
    }

    // API 응답 저장: { [프로파일 이름]: { bosses, level, at } }
    const loadApiCache = () => {
        const c = Store.load(API_CACHE_NAME, {});
        return isObject(c) ? c : {};
    };
    const saveApiCache = (cache) => Store.save(API_CACHE_NAME, cache);

    window.BcStore = Object.freeze({
        defaultState, normalizeState, normalizeRow, positiveDigits, champDigits, parseManualTime, formatManualTime, formatManualLabel,
        DEFAULT_ORDER, orderFrom, orderIndices, normalizeColor, nextGroupColor,
        load, save, loadApiCache, saveApiCache,
    });
})();
