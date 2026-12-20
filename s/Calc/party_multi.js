/* ── 파티 분배 계산기: [단일 분배] / [다중 분배] 탭 + 다중 분배(고정파티 정산) ──
 * 다중 분배: 2~3인이 아이템을 나눠 갖고 각자 판매했을 때, 모두가 같은 금액을 갖도록 서로 줄 금액 계산
 *  - 판매 수수료: 판 사람 기준 MVP 3% / 일반 5% (아이템마다 1의 자리 이하 버림)
 *  - 메소를 받을 때: 받는 사람 기준 MVP 3% / 일반 5%, 타서버면 1% 추가 (복리) — 단일 분배와 같은 규칙
 *  - 최소 수수료: 남는 사람만 주고 모자란 사람만 받음 (받은 걸 다시 넘기지 않음, 이체 최대 2번)
 *  - 목표 금액 T: 남는 사람이 내놓는 합 ≥ 모자란 사람이 T가 되려고 받아야 하는 합 을 만족하는 가장 큰 정수
 * 탭: 주소 #multi 이면 다중 분배 (새로고침 · 링크 공유해도 유지)
 *     마지막에 고른 탭은 localStorage 'maple_util_party_tab' ('single' | 'multi') → 주소에 #multi 가 없어도 다음에 그 탭으로 열림
 * 분류: 인원(2인 · 3인)이 위, 프로필이 그 아래 → 2인 프로필과 3인 프로필은 따로
 * 프로필: [프로필 1 ⊗] [프로필 2 ⊗] … [+] / 지금 프로필 이름을 누르면 이름 변경 (Enter · 바깥 클릭 = 확정, Esc = 취소)
 *         ⊗ = 삭제 (확인 창에서 [삭제] · [취소], 마지막 하나를 지우면 빈 프로필 1이 새로 생김)
 * 파티원 이름: 블럭 제목(파티원 A ✎)을 누르면 이름 변경 (Enter · 바깥 클릭 = 확정, Esc = 취소, 비우면 기본 A · B · C)
 *         프로필마다 따로 저장 · 정산 결과(A → B)와 아이템 메모에도 그 이름으로 표시
 * 분배 기록: 정산 결과 오른쪽 끝 [저장] → 오른쪽 기록 박스 맨 위에 추가 (최근 HISTORY_MAX개, ⊗ = 기록 하나 삭제)
 *       localStorage 'maple_util_party_multi_history' = [{ at: 저장 시각(ms), names: [파티원 이름(없으면 A · B · C)], sold: 판매 합계(수수료 빼기 전), each: 1인 수령(목표 T),
 *                                                          items: [{ owner: 파티원 이름, name: 아이템명, price: 판매가(메소, 수수료 빼기 전) }] }]
 *       기록 박스 맨 아래 가로 전체 얇은 띠(살짝 어두운 색) 가운데 펼치기 버튼(arrow-down-to-line) → 띠 위로 아이템 목록 (파티원 · 아이템명 · 판매가), 펼치면 아이콘 180도 회전 = 접기 (펼침 상태는 저장 안 함)
 *       items가 없는 예전 기록은 펼치기 버튼 없음
 *       최근 기록이 앞, 프로필 · 인원과 관계없이 하나의 목록
 * 저장: localStorage 'maple_util_party_multi' =
 *       { count: 2|3, groups: { 2: 인원별, 3: 인원별 } }
 *       인원별 = { active: 프로필 id, profiles: [{ id, name, people: 파티원[] }] }
 *       파티원 = { name(비면 기본 A · B · C), mvp, other, items: [{ name, price(억, 입력 그대로) }] }
 *       입력할 때마다 저장 → 새로고침해도 그대로
 *       예전 형식은 옮김: { count, people } → 그 인원의 프로필 1 / { active, profiles: [{ …, sets }] } → 입력이 있는 인원마다 같은 이름 프로필
 */
(function () {
    'use strict';

    const UK = 100000000;
    const NAMES = ['A', 'B', 'C'];
    const MAX_ITEMS = 10;
    const MAX_NAME = 12;          // 파티원 이름
    const MAX_PROFILE_NAME = 20;  // 프로필 이름
    const KEY = 'maple_util_party_multi';
    const HISTORY_KEY = 'maple_util_party_multi_history';
    const HISTORY_MAX = 30;
    const TAB_KEY = 'maple_util_party_tab';

    // localStorage JSON 읽기 · 쓰기 (저장소를 못 쓰거나 값이 깨졌으면 fallback, 쓰기 실패는 무시)
    function readJson(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            return raw === null ? fallback : JSON.parse(raw);
        } catch (e) {
            return fallback;
        }
    }

    function writeJson(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { }
    }

    function newProfile(id) {
        return { id, name: `프로필 ${id}`, people: [] };
    }

    function cleanName(name, id) {
        return typeof name === 'string' && name.trim() ? name.trim().slice(0, MAX_PROFILE_NAME) : `프로필 ${id}`;
    }

    // 인원별 → 항상 { active, profiles: [≥1] }
    function normalizeGroup(g) {
        const profiles = (g && Array.isArray(g.profiles) ? g.profiles : [])
            .filter((p) => p && Number.isInteger(p.id) && p.id > 0)
            .map((p) => ({ id: p.id, name: cleanName(p.name, p.id), people: Array.isArray(p.people) ? p.people : [] }));
        if (!profiles.length) profiles.push(newProfile(1));
        const active = profiles.some((p) => p.id === (g && g.active)) ? g.active : profiles[0].id;
        return { active, profiles };
    }

    // 저장값 → 항상 { count, groups: { 2, 3 } }
    function normalize(v) {
        if (v && Array.isArray(v.people)) {
            // 예전 형식 1: 한 벌만 저장
            const count = v.count === 2 ? 2 : 3;
            const groups = { 2: null, 3: null };
            groups[count] = { active: 1, profiles: [{ ...newProfile(1), people: v.people.slice(0, count) }] };
            return { count, groups: { 2: normalizeGroup(groups[2]), 3: normalizeGroup(groups[3]) } };
        }
        if (v && Array.isArray(v.profiles)) {
            // 예전 형식 2: 프로필 안에 2인 · 3인 → 입력이 있는 인원 쪽에 같은 id · 이름으로
            const groups = { 2: { active: null, profiles: [] }, 3: { active: null, profiles: [] } };
            let count = 3;
            v.profiles.forEach((p) => {
                if (!p || !Number.isInteger(p.id)) return;
                [2, 3].forEach((c) => {
                    const people = p.sets && Array.isArray(p.sets[c]) ? p.sets[c] : [];
                    if (!people.length) return;
                    groups[c].profiles.push({ id: p.id, name: p.name, people });
                    if (p.id === v.active) groups[c].active = p.id;
                });
                if (p.id === v.active) count = p.count === 2 ? 2 : 3;
            });
            return { count, groups: { 2: normalizeGroup(groups[2]), 3: normalizeGroup(groups[3]) } };
        }
        const groups = (v && v.groups) || {};
        return {
            count: v && v.count === 2 ? 2 : 3,
            groups: { 2: normalizeGroup(groups[2]), 3: normalizeGroup(groups[3]) },
        };
    }

    // ── 계산 (순수 함수) ──

    function applyFee(amount, feePercent) {
        return Math.floor(amount * (1 - feePercent / 100));
    }

    function sellFee(p) {
        return p.mvp ? 3 : 5;
    }

    // t 메소를 보냈을 때 p가 실제로 받는 금액
    function received(t, p) {
        const r = applyFee(t, sellFee(p));
        return p.other ? applyFee(r, 1) : r;
    }

    // p가 need 메소를 실제로 받으려면 보내야 하는 최소 금액
    function sendFor(need, p) {
        if (need <= 0) return 0;
        const keep = (1 - sellFee(p) / 100) * (p.other ? 0.99 : 1);
        let t = Math.ceil(need / keep);
        while (received(t, p) < need) t++;
        while (t > 0 && received(t - 1, p) >= need) t--;
        return t;
    }

    // people: [{ mvp, other, prices: [메소, …] }] → 결과
    function solve(people) {
        const sold = people.map((p) => p.prices.reduce((a, v) => a + v, 0));
        const net = people.map((p) => p.prices.reduce((a, v) => a + applyFee(v, sellFee(p)), 0));

        const feasible = (T) => {
            let give = 0;
            let need = 0;
            people.forEach((p, i) => {
                if (net[i] > T) give += net[i] - T;
                else need += sendFor(T - net[i], p);
            });
            return give >= need;
        };

        // 가장 작은 순수익은 항상 가능 → 가장 큰 가능한 T를 이분 탐색
        let lo = Math.min(...net);
        let hi = Math.max(...net);
        while (lo < hi) {
            const mid = Math.floor((lo + hi + 1) / 2);
            if (feasible(mid)) lo = mid;
            else hi = mid - 1;
        }
        const T = lo;

        const givers = people.map((_, i) => i).filter((i) => net[i] > T);
        const takers = people.map((_, i) => i).filter((i) => net[i] < T);
        const transfers = [];
        if (givers.length === 1) {
            // 한 명이 남음 → 모자란 사람들에게 딱 필요한 만큼
            takers.forEach((j) => {
                const amount = sendFor(T - net[j], people[j]);
                transfers.push({ from: givers[0], to: j, amount });
            });
        } else if (takers.length === 1) {
            // 여러 명이 남음 → 남는 만큼 전부 모자란 한 명에게
            givers.forEach((i) => transfers.push({ from: i, to: takers[0], amount: net[i] - T }));
        }
        transfers.forEach((t) => { t.received = received(t.amount, people[t.to]); });

        const final = net.slice();
        transfers.forEach((t) => {
            final[t.from] -= t.amount;
            final[t.to] += t.received;
        });
        const transferFee = transfers.reduce((a, t) => a + t.amount - t.received, 0);
        return { sold, net, T, transfers, final, transferFee };
    }

    // ── 화면 ──

    function fmt(n) {
        return n.toLocaleString('ko-KR');
    }

    function fmtUk(n) {
        return `${(n / UK).toFixed(2)}억`;
    }

    // 금액 + 아래 줄에 x.xx억 / plain: 쉼표 없이 (정산 줄: 게임에 그대로 입력하기 쉽게)
    function money(n, plain) {
        return `${plain ? String(n) : fmt(n)}<br><span class="uk-sub">${fmtUk(n)}</span>`;
    }

    function esc(s) {
        return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    }

    // ── 분배 기록 ──

    function loadHistory() {
        const v = readJson(HISTORY_KEY, []);
        return Array.isArray(v)
            ? v.filter((h) => h && Number.isFinite(h.at) && Array.isArray(h.names) && Number.isFinite(h.sold) && Number.isFinite(h.each))
                .map((h) => Object.assign({}, h, {
                    items: (Array.isArray(h.items) ? h.items : []).filter((it) => it && Number.isFinite(it.price)),
                }))
            : [];
    }

    function storeHistory(list) {
        writeJson(HISTORY_KEY, list.slice(0, HISTORY_MAX));
    }

    // 저장 시각 → 'YYYY-MM-DD HH:mm'
    function fmtDate(ms) {
        const d = new Date(ms);
        const p2 = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
    }

    // 기록 아이템 목록 (펼쳤을 때): 파티원 | 아이템명 | 판매가
    function historyItemsHtml(h) {
        return `
            <table class="history-items">
                <thead><tr><th>파티원</th><th>아이템</th><th>판매가</th></tr></thead>
                <tbody>${h.items.map((it) => `
                    <tr>
                        <td>${esc(it.owner || '')}</td>
                        <td>${esc(it.name || '이름 없음')}</td>
                        <td class="num" title="${fmt(it.price)} 메소">${fmtUk(it.price)}</td>
                    </tr>`).join('')}
                </tbody>
            </table>`;
    }

    // open: 펼친 기록의 at Set
    function historyHtml(list, open) {
        const rows = list.length
            ? `<ul class="history-list">${list.map((h) => {
                const on = open.has(h.at);
                const toggle = h.items.length
                    ? `<button type="button" class="history-toggle" data-act="history-toggle" data-at="${h.at}" aria-expanded="${on}" title="${on ? '접기' : '아이템 펼치기'}" aria-label="${fmtDate(h.at)} 아이템 ${on ? '접기' : '펼치기'}"><span class="icon icon-arrow-down-to-line" aria-hidden="true"></span></button>`
                    : '';
                return `
                <li class="history-row">
                    <div class="history-top">
                        <span class="history-date">${fmtDate(h.at)}</span>
                        <button type="button" class="history-del" data-act="history-del" data-at="${h.at}" title="기록 삭제" aria-label="${fmtDate(h.at)} 기록 삭제"><span class="icon icon-x" aria-hidden="true"></span></button>
                    </div>
                    <div class="history-names">${h.names.map((n) => esc(n)).join(' · ')}</div>
                    <div class="history-vals">
                        <span>판매 합계 <b title="${fmt(h.sold)} 메소">${fmtUk(h.sold)}</b></span>
                        <span>1인 <b title="${fmt(h.each)} 메소">${fmtUk(h.each)}</b></span>
                    </div>
                    ${on && h.items.length ? historyItemsHtml(h) : ''}
                    ${toggle}
                </li>`;
            }).join('')}</ul>`
            : '<div class="note">정산 결과의 [저장]을 누르면 여기에 기록됩니다.</div>';
        return `<h2>분배 기록</h2>${rows}`;
    }

    // 줄 맞춤용 빈 줄 (보이지 않음, 입력 · 저장 대상 아님): 실제 줄과 같은 구조라 높이가 같음
    const PAD_ITEM_ROW = '<div class="item-row is-pad"><input class="item-name" tabindex="-1" disabled><input class="item-price" tabindex="-1" disabled><span class="item-remove"></span></div>';
    const PAD_SEND_ROW = '<div class="send-row is-pad" aria-hidden="true"><span class="send-to">→</span><span class="send-meso">0</span><span class="send-uk">0.00억</span></div>';

    function itemRowHtml(item) {
        const it = item || {};
        return `
            <div class="item-row">
                <input class="item-name" type="text" maxlength="30" aria-label="아이템명" value="${esc(it.name || '')}">
                <input class="item-price" type="number" min="0" step="any" aria-label="판매가 (억)" value="${esc(it.price || '')}">
                <button type="button" class="item-remove" data-act="item-remove" title="아이템 삭제" aria-label="아이템 삭제">×</button>
            </div>`;
    }

    function cleanPersonName(name) {
        return typeof name === 'string' ? name.trim().slice(0, MAX_NAME) : '';
    }

    // 블럭 제목: 이름 (없으면 파티원 A) + ✎, 누르면 이름 변경
    function personTitleHtml(i, name) {
        return `<button type="button" class="block-title person-title" data-act="person-rename" title="눌러서 이름 변경">${esc(name || `파티원 ${NAMES[i]}`)}<span class="person-edit" aria-hidden="true">✎</span></button>`;
    }

    // saved: 저장된 { name, mvp, other, items } (없으면 기본값)
    function personHtml(i, saved) {
        const sp = saved || {};
        const name = cleanPersonName(sp.name);
        const items = Array.isArray(sp.items) && sp.items.length ? sp.items.slice(0, MAX_ITEMS) : [null];
        return `
            <div class="block member multi-person" data-p="${i}" data-name="${esc(name)}">
                <div class="block-header">${personTitleHtml(i, name)}</div>
                <div class="block-checks">
                    <div class="chk-row">
                        <label class="chk-wrap"><input type="checkbox" class="p-mvp" ${sp.mvp === false ? '' : 'checked'}><span>MVP</span></label>
                        <label class="chk-wrap"><input type="checkbox" class="p-other" ${sp.other ? 'checked' : ''}><span>타서버</span></label>
                    </div>
                    <!-- 이 파티원이 보낼 메소: [→ 받는이] [메소] [x.xx억] 줄 (없으면 비어 있음, render에서 채움) -->
                    <div class="p-sends"></div>
                </div>
                <div class="item-head" aria-hidden="true"><span class="item-name">아이템명</span><span class="item-price">판매가(억)</span><span class="item-remove"></span></div>
                <div class="item-list">${items.map(itemRowHtml).join('')}</div>
                <!-- 빈 줄 (박스 없이 공간만): 아이템 줄이 가장 많은 파티원에 맞춰 채움 → 아래 칸들이 같은 가로줄 -->
                <div class="item-pad" aria-hidden="true"></div>
                <button type="button" class="item-add" data-act="item-add">+ 아이템 추가</button>
                <div class="fee-info p-fee">—</div>
                <div class="amount-row">
                    <div class="amount-item">
                        <div class="alabel">판매 후 수령</div>
                        <div class="aval transfer p-net">—</div>
                    </div>
                    <div class="amount-item">
                        <div class="alabel">최종 수령</div>
                        <div class="aval p-final">—</div>
                    </div>
                </div>
            </div>`;
    }

    function mountMulti(root) {
        const peopleEl = root.querySelector('#multiPeople');
        const resultEl = root.querySelector('#multiResult');
        const profilesEl = root.querySelector('#multiProfiles');
        const historyEl = root.querySelector('#multiHistory');
        let lastResult = null;   // 지금 정산 결과 → [저장]하면 기록에 추가 ({ names, items, sold, each })

        const openHistory = new Set();   // 펼친 기록 (저장 안 함)

        function renderHistory() {
            historyEl.innerHTML = historyHtml(loadHistory(), openHistory);
        }
        const state = normalize(readJson(KEY, null));
        let renaming = false;

        const count = () => state.count;
        const group = () => state.groups[state.count];
        const current = () => group().profiles.find((p) => p.id === group().active);

        function blocks() {
            return [...peopleEl.querySelectorAll('.multi-person')];
        }

        // 지금 화면(프로필 · 인원)의 입력을 state에 넣고 저장 → 저장한 입력 그대로(문자열, 빈 줄 포함) 반환
        //  계산용 값은 readPeople(raw)로 따로 만듦 (저장값은 입력 그대로 유지해야 새로고침 때 입력칸이 같음)
        function save(bs = blocks()) {
            const raw = bs.map((b) => ({
                name: b.dataset.name || '',
                mvp: b.querySelector('.p-mvp').checked,
                other: b.querySelector('.p-other').checked,
                items: [...b.querySelectorAll('.item-list .item-row')].map((r) => ({
                    name: r.querySelector('.item-name').value,
                    price: r.querySelector('.item-price').value,
                })),
            }));
            current().people = raw;
            writeJson(KEY, state);
            return raw;
        }

        function renderProfiles() {
            profilesEl.innerHTML = group().profiles.map((p) => {
                const on = p.id === group().active;
                if (on && renaming) {
                    return `<input class="profile-name-input" type="text" maxlength="${MAX_PROFILE_NAME}" value="${esc(p.name)}" aria-label="프로필 이름">`;
                }
                return `
                    <span class="profile-chip${on ? ' is-on' : ''}">
                        <button type="button" class="profile-tab" data-profile="${p.id}" aria-pressed="${on}"
                            title="${on ? '눌러서 이름 변경' : '이 프로필로 전환'}">${esc(p.name)}</button>
                        <button type="button" class="profile-del" data-del="${p.id}" title="프로필 삭제" aria-label="${esc(p.name)} 삭제"><span class="icon icon-x" aria-hidden="true"></span></button>
                    </span>`;
            }).join('') + '<button type="button" class="profile-add" data-act="profile-add" title="프로필 추가" aria-label="프로필 추가">+</button>';
            const input = profilesEl.querySelector('.profile-name-input');
            if (input) {
                input.focus();
                input.select();
            }
        }

        // 프로필 · 인원이 바뀌면 파티원 칸을 다시 만듦
        function build() {
            const set = current().people;
            peopleEl.innerHTML = NAMES.slice(0, count()).map((_, i) => personHtml(i, set[i])).join('');
            root.querySelectorAll('[data-count]').forEach((btn) => {
                btn.setAttribute('aria-pressed', String(Number(btn.dataset.count) === count()));
            });
            renderProfiles();
            render();
        }

        // save()가 읽은 입력(raw) → 계산용 (이름 공백 제거, 판매가 메소 정수, 판매가 없는 줄 제외)
        function readPeople(raw) {
            return raw.map((p, i) => ({
                label: p.name || NAMES[i],
                mvp: p.mvp,
                other: p.other,
                items: p.items.map((it) => ({
                    name: it.name.trim(),
                    price: Math.round((parseFloat(it.price) || 0) * UK),
                })).filter((it) => it.price > 0),
            })).map((p) => ({ ...p, prices: p.items.map((it) => it.price) }));
        }

        // 파티원 블럭끼리 같은 가로줄: 아이템 줄 수가 적은 파티원은 빈 줄(보이지 않음)로 채움
        function syncItemPads(bs = blocks()) {
            const counts = bs.map((b) => b.querySelector('.item-list').children.length);
            const max = Math.max(0, ...counts);
            bs.forEach((b, i) => { b.querySelector('.item-pad').innerHTML = PAD_ITEM_ROW.repeat(max - counts[i]); });
        }

        function render() {
            const bs = blocks();
            const people = readPeople(save(bs));
            syncItemPads(bs);
            const any = people.some((p) => p.prices.length);
            const r = solve(people);

            // 보낼 메소: 받는이 · 메소(1의 자리까지, 쉼표 없이 = 게임에 그대로 입력) · x.xx억
            //  보낼 줄이 가장 많은 파티원에 맞춰 나머지는 빈 줄(보이지 않음)로 채움 → 같은 가로줄
            const sends = bs.map((_, i) => (any ? r.transfers.filter((t) => t.from === i && t.amount > 0) : []));
            const maxSends = Math.max(0, ...sends.map((s) => s.length));

            bs.forEach((b, i) => {
                const p = people[i];
                // 두 줄: 판매 합계 / 수수료 (판매가가 없어도 두 줄 유지 → 파티원 블럭끼리 같은 가로줄)
                b.querySelector('.p-fee').innerHTML = `
                    <div>판매 합계 <span class="fee-chain">${p.prices.length ? fmtUk(r.sold[i]) : '—'}</span></div>
                    <div>수수료 <span class="fee-result">${sellFee(p)}%</span></div>`;
                b.querySelector('.p-net').innerHTML = any ? money(r.net[i]) : '—';
                b.querySelector('.p-final').innerHTML = any ? money(r.final[i]) : '—';
                b.querySelector('.p-sends').innerHTML = sends[i].map((t) => `
                    <div class="send-row">
                        <span class="send-to">→ ${esc(people[t.to].label)}</span>
                        <span class="send-meso">${t.amount}</span>
                        <span class="send-uk">${fmtUk(t.amount)}</span>
                    </div>`).join('') + PAD_SEND_ROW.repeat(maxSends - sends[i].length);
            });

            if (!any) {
                lastResult = null;
                resultEl.innerHTML = '<div class="note">아이템 판매가를 입력하면 정산 결과가 나옵니다.</div>';
                return;
            }
            lastResult = {
                names: people.map((p) => p.label),
                items: [].concat(...people.map((p) => p.items.map((it) => ({ owner: p.label, name: it.name, price: it.price })))),
                sold: r.sold.reduce((a, v) => a + v, 0),
                each: r.T,
            };

            const list = r.transfers.filter((t) => t.amount > 0);
            const rows = list.length
                ? list.map((t) => `
                    <li class="transfer-row">
                        <span class="tr-who">${esc(people[t.from].label)} → ${esc(people[t.to].label)}</span>
                        <span class="tr-amount">${money(t.amount, true)}</span>
                        <span class="tr-recv">${esc(people[t.to].label)} 실수령 ${t.received}</span>
                    </li>`).join('')
                : '<li class="transfer-row is-none">주고받을 금액 없음 (이미 같음)</li>';

            const itemsNote = people.map((p, i) => p.items.length
                ? `${esc(p.label)}: ${p.items.map((it) => `${esc(it.name || '이름 없음')} ${fmtUk(it.price)}`).join(', ')}`
                : '').filter(Boolean).join('<br>');

            resultEl.innerHTML = `
                <div class="result-head">
                    <h2>정산 결과</h2>
                    <button type="button" class="history-save" data-act="history-save" title="파티원 · 판매 합계 · 1인 수령 · 아이템을 오른쪽 기록에 저장">저장</button>
                </div>
                <ul class="transfer-list">${rows}</ul>
                <div class="summary-grid">
                    <div class="summary-item">
                        <div class="slabel">1인 수령 (목표)</div>
                        <div class="sval">${money(r.T)}</div>
                    </div>
                    <div class="summary-item">
                        <div class="slabel">주고받기 수수료</div>
                        <div class="sval">${money(r.transferFee)}</div>
                    </div>
                </div>
                <div class="note">
                    ${itemsNote}<br>
                    <span style="color:var(--muted);font-size:0.7rem">※ 남는 사람만 주고 모자란 사람만 받음 (수수료 최소) · 1의 자리 이하 버림 · 버림 때문에 최종 수령이 몇 메소 다를 수 있음</span>
                </div>`;
        }

        // 삭제 확인 창: [삭제] · [취소] (Esc · 바깥 = 취소)
        const dialog = document.createElement('dialog');
        dialog.className = 'confirm-dialog';
        dialog.innerHTML = `
            <form method="dialog">
                <p class="confirm-msg"></p>
                <div class="confirm-btns">
                    <button type="submit" class="confirm-btn is-danger" value="delete">삭제</button>
                    <button type="submit" class="confirm-btn" value="cancel">취소</button>
                </div>
            </form>`;
        document.body.append(dialog);
        let pendingDelete = null;
        dialog.addEventListener('click', (e) => {
            if (e.target === dialog) dialog.close('cancel'); // 바깥(배경) 클릭
        });
        dialog.addEventListener('close', () => {
            const id = pendingDelete;
            pendingDelete = null;
            if (dialog.returnValue === 'delete' && id !== null) deleteProfile(id);
        });

        function askDelete(id) {
            const p = group().profiles.find((x) => x.id === id);
            if (!p) return;
            pendingDelete = id;
            dialog.returnValue = '';
            dialog.querySelector('.confirm-msg').textContent = `${count()}인 '${p.name}' 프로필을 삭제할까요?`;
            dialog.showModal();
            dialog.querySelector('.confirm-btn:not(.is-danger)').focus();
        }

        function deleteProfile(id) {
            const g = group();
            const idx = g.profiles.findIndex((p) => p.id === id);
            if (idx < 0) return;
            g.profiles.splice(idx, 1);
            if (!g.profiles.length) g.profiles.push(newProfile(1));
            if (g.active === id) g.active = g.profiles[Math.max(0, idx - 1)].id;
            renaming = false;
            build();
        }

        // 프로필 이름 변경 끝: commit = 확정 (비우면 그대로)
        function finishRename(input, commit) {
            if (!renaming || !input) return;
            renaming = false;
            const name = input.value.trim().slice(0, MAX_PROFILE_NAME);
            if (commit && name) {
                current().name = name;
                writeJson(KEY, state);
            }
            renderProfiles();
        }

        // 파티원 이름 변경 끝: commit = 확정 (비우면 기본 이름), refocus = 키보드로 끝냈을 때 제목에 다시 포커스
        function finishPersonRename(input, commit, refocus) {
            const person = input.closest('.multi-person');
            if (!person || input.dataset.done) return;
            input.dataset.done = '1';
            if (commit) person.dataset.name = cleanPersonName(input.value);
            person.querySelector('.block-header').innerHTML = personTitleHtml(Number(person.dataset.p), person.dataset.name);
            if (refocus) person.querySelector('.person-title').focus();
            render();
        }

        const isNameInput = (el) => el.classList.contains('person-name-input');
        // 다시 그리기는 입력 하나에 한 번: 글자 · 숫자칸은 input, 체크박스는 change (모든 브라우저에서 발생)
        //  파티원 이름 입력칸은 둘 다 제외 (확정할 때 finishPersonRename에서 다시 그림)
        const isCheckbox = (el) => el.type === 'checkbox';
        peopleEl.addEventListener('input', (e) => { if (!isNameInput(e.target) && !isCheckbox(e.target)) render(); });
        peopleEl.addEventListener('change', (e) => { if (isCheckbox(e.target)) render(); });

        // 아이템 칸: 키보드 ↑ · ↓ = 같은 파티원의 위 · 아래 아이템 같은 칸으로 포커스 이동 (값은 안 바뀜)
        peopleEl.addEventListener('keydown', (e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            const input = e.target.closest('.item-list .item-row > input');
            if (!input) return;
            e.preventDefault();
            const row = input.closest('.item-row');
            const next = e.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling;
            const target = next && next.querySelector('.' + input.className.split(' ')[0]);
            if (target) target.focus();
        });
        // 이름 입력칸 공통: Enter = 확정, Esc = 취소 (둘 다 키보드 → refocus), 바깥 클릭 = 확정
        function bindInlineEdit(container, isInput, finish) {
            container.addEventListener('keydown', (e) => {
                if (!isInput(e.target)) return;
                if (e.key === 'Enter') finish(e.target, true, true);
                else if (e.key === 'Escape') finish(e.target, false, true);
            });
            container.addEventListener('focusout', (e) => {
                if (isInput(e.target)) finish(e.target, true, false);
            });
        }
        bindInlineEdit(peopleEl, isNameInput, finishPersonRename);
        bindInlineEdit(profilesEl, (el) => el.classList.contains('profile-name-input'), finishRename);
        root.addEventListener('click', (e) => {
            const btn = e.target.closest('button');
            if (!btn) return;
            if (btn.dataset.count) {
                renaming = false;
                state.count = Number(btn.dataset.count) === 2 ? 2 : 3;
                build();
                return;
            }
            if (btn.dataset.del) {
                askDelete(Number(btn.dataset.del));
                return;
            }
            if (btn.dataset.profile) {
                const id = Number(btn.dataset.profile);
                if (id === group().active) {
                    renaming = true;
                    renderProfiles();
                } else {
                    group().active = id;
                    build();
                }
                return;
            }
            if (btn.dataset.act === 'history-save') {
                if (!lastResult) return;
                const list = loadHistory();
                list.unshift(Object.assign({ at: Date.now() }, lastResult));
                storeHistory(list);
                renderHistory();
                btn.textContent = '저장됨';
                btn.disabled = true;
                setTimeout(() => {
                    btn.textContent = '저장';
                    btn.disabled = false;
                }, 1200);
                return;
            }
            if (btn.dataset.act === 'history-toggle') {
                const at = Number(btn.dataset.at);
                if (openHistory.has(at)) openHistory.delete(at);
                else openHistory.add(at);
                renderHistory();
                return;
            }
            if (btn.dataset.act === 'history-del') {
                const at = Number(btn.dataset.at);
                storeHistory(loadHistory().filter((h) => h.at !== at));
                renderHistory();
                return;
            }
            if (btn.dataset.act === 'profile-add') {
                const id = Math.max(...group().profiles.map((p) => p.id)) + 1;
                group().profiles.push(newProfile(id));
                group().active = id;
                build();
                return;
            }
            const person = btn.closest('.multi-person');
            if (btn.dataset.act === 'person-rename' && person) {
                const i = Number(person.dataset.p);
                const head = person.querySelector('.block-header');
                head.innerHTML = `<input class="person-name-input" type="text" maxlength="${MAX_NAME}" value="${esc(person.dataset.name || '')}" placeholder="${NAMES[i]}" aria-label="파티원 ${NAMES[i]} 이름">`;
                const input = head.querySelector('input');
                input.focus();
                input.select();
                return;
            }
            if (btn.dataset.act === 'item-add' && person) {
                const list = person.querySelector('.item-list');
                if (list.children.length >= MAX_ITEMS) return;
                list.insertAdjacentHTML('beforeend', itemRowHtml());
                list.lastElementChild.querySelector('.item-name').focus();
                save();
                syncItemPads();
            } else if (btn.dataset.act === 'item-remove' && person) {
                const list = person.querySelector('.item-list');
                const row = btn.closest('.item-row');
                // 마지막 한 줄은 지우지 않고 비움
                if (list.children.length > 1) row.remove();
                else row.querySelectorAll('input').forEach((inp) => { inp.value = ''; });
                render();
            }
        });

        build();
        renderHistory();
    }

    // ── 탭 ──
    function mountTabs() {
        const tabs = [...document.querySelectorAll('.calc-tab')];
        function show(name) {
            tabs.forEach((t) => {
                const on = t.dataset.tab === name;
                t.setAttribute('aria-selected', String(on));
                document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
            });
        }
        function choose(name) {
            history.replaceState(null, '', name === 'multi' ? '#multi' : location.pathname + location.search);
            show(name);
        }
        tabs.forEach((t) => t.addEventListener('click', () => {
            writeJson(TAB_KEY, t.dataset.tab);
            choose(t.dataset.tab);
        }));
        choose(location.hash === '#multi' || readJson(TAB_KEY, null) === 'multi' ? 'multi' : 'single');
    }

    mountMulti(document.getElementById('viewMulti'));
    mountTabs();

    window.PartyMulti = Object.freeze({ solve, received, sendFor });
})();
