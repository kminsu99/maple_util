/* ── 파티 분배 계산기: [단일 분배] / [다중 분배] 탭 + 다중 분배(고정파티 정산) ──
 * 다중 분배: 2~3인이 아이템을 나눠 갖고 각자 판매했을 때, 모두가 같은 금액을 갖도록 서로 줄 금액 계산
 *  - 판매 수수료: 판 사람 기준 MVP 3% / 일반 5% (아이템마다 1의 자리 이하 버림)
 *  - 메소를 받을 때: 받는 사람 기준 MVP 3% / 일반 5%, 타서버면 1% 추가 (복리) — 단일 분배와 같은 규칙
 *  - 최소 수수료: 남는 사람만 주고 모자란 사람만 받음 (받은 걸 다시 넘기지 않음, 이체 최대 2번)
 *  - 목표 금액 T: 남는 사람이 내놓는 합 ≥ 모자란 사람이 T가 되려고 받아야 하는 합 을 만족하는 가장 큰 정수
 * 탭: 주소 #multi 이면 다중 분배 (새로고침 · 링크 공유해도 유지)
 * 저장: localStorage 'maple_util_party_multi' = { count, people: [{ mvp, other, items: [{ name, price(억, 입력 그대로) }] }] }
 *       입력할 때마다 저장 → 새로고침해도 그대로
 */
(function () {
    'use strict';

    const UK = 100000000;
    const NAMES = ['A', 'B', 'C'];
    const MAX_ITEMS = 10;
    const KEY = 'maple_util_party_multi';

    function loadSaved() {
        try {
            const v = JSON.parse(localStorage.getItem(KEY) || 'null');
            return v && typeof v === 'object' ? v : null;
        } catch (e) {
            return null;
        }
    }

    function store(v) {
        try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { }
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

    function itemRowHtml(item) {
        const it = item || {};
        return `
            <div class="item-row">
                <input class="item-name" type="text" maxlength="30" placeholder="아이템명" aria-label="아이템명" value="${esc(it.name || '')}">
                <input class="item-price" type="number" min="0" step="any" placeholder="판매가 (억)" aria-label="판매가 (억)" value="${esc(it.price || '')}">
                <button type="button" class="item-remove" data-act="item-remove" title="아이템 삭제" aria-label="아이템 삭제">×</button>
            </div>`;
    }

    // saved: 저장된 { mvp, other, items } (없으면 기본값)
    function personHtml(i, saved) {
        const sp = saved || {};
        const items = Array.isArray(sp.items) && sp.items.length ? sp.items.slice(0, MAX_ITEMS) : [null];
        return `
            <div class="block member multi-person" data-p="${i}">
                <div class="block-header">
                    <span class="block-title">파티원 ${NAMES[i]}</span>
                </div>
                <div class="block-checks">
                    <label class="chk-wrap"><input type="checkbox" class="p-mvp" ${sp.mvp === false ? '' : 'checked'}><span>MVP</span></label>
                    <label class="chk-wrap"><input type="checkbox" class="p-other" ${sp.other ? 'checked' : ''}><span>타서버</span></label>
                </div>
                <div class="item-list">${items.map(itemRowHtml).join('')}</div>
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
        const saved = loadSaved() || {};
        let count = saved.count === 2 ? 2 : 3;

        peopleEl.innerHTML = NAMES.map((_, i) => personHtml(i, (saved.people || [])[i])).join('');

        // 숨긴 C까지 전부 저장 (2인 ↔ 3인 바꿔도 유지)
        function save() {
            store({
                count,
                people: [...peopleEl.querySelectorAll('.multi-person')].map((b) => ({
                    mvp: b.querySelector('.p-mvp').checked,
                    other: b.querySelector('.p-other').checked,
                    items: [...b.querySelectorAll('.item-row')].map((r) => ({
                        name: r.querySelector('.item-name').value,
                        price: r.querySelector('.item-price').value,
                    })),
                })),
            });
        }

        function blocks() {
            return [...peopleEl.querySelectorAll('.multi-person')].slice(0, count);
        }

        function readPeople() {
            return blocks().map((b) => ({
                mvp: b.querySelector('.p-mvp').checked,
                other: b.querySelector('.p-other').checked,
                items: [...b.querySelectorAll('.item-row')].map((r) => ({
                    name: r.querySelector('.item-name').value.trim(),
                    price: Math.round((parseFloat(r.querySelector('.item-price').value) || 0) * UK),
                })).filter((it) => it.price > 0),
            })).map((p) => ({ ...p, prices: p.items.map((it) => it.price) }));
        }

        function render() {
            save();
            peopleEl.querySelectorAll('.multi-person').forEach((b, i) => { b.hidden = i >= count; });
            root.querySelectorAll('[data-count]').forEach((btn) => {
                btn.setAttribute('aria-pressed', String(Number(btn.dataset.count) === count));
            });

            const people = readPeople();
            const any = people.some((p) => p.prices.length);
            const r = solve(people);

            blocks().forEach((b, i) => {
                const p = people[i];
                b.querySelector('.p-fee').innerHTML = p.prices.length
                    ? `판매 합계 <span class="fee-chain">${fmtUk(r.sold[i])}</span> · 수수료 <span class="fee-result">${sellFee(p)}%</span>`
                    : '—';
                b.querySelector('.p-net').innerHTML = any ? money(r.net[i]) : '—';
                b.querySelector('.p-final').innerHTML = any ? money(r.final[i]) : '—';
            });

            if (!any) {
                resultEl.innerHTML = '<div class="note">아이템 판매가를 입력하면 정산 결과가 나옵니다.</div>';
                return;
            }

            const list = r.transfers.filter((t) => t.amount > 0);
            const rows = list.length
                ? list.map((t) => `
                    <li class="transfer-row">
                        <span class="tr-who">${NAMES[t.from]} → ${NAMES[t.to]}</span>
                        <span class="tr-amount">${money(t.amount, true)}</span>
                        <span class="tr-recv">${NAMES[t.to]} 실수령 ${t.received}</span>
                    </li>`).join('')
                : '<li class="transfer-row is-none">주고받을 금액 없음 (이미 같음)</li>';

            const itemsNote = people.map((p, i) => p.items.length
                ? `${NAMES[i]}: ${p.items.map((it) => `${esc(it.name || '이름 없음')} ${fmtUk(it.price)}`).join(', ')}`
                : '').filter(Boolean).join('<br>');

            resultEl.innerHTML = `
                <h2>정산 결과</h2>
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

        root.addEventListener('input', render);
        root.addEventListener('change', render);
        root.addEventListener('click', (e) => {
            const btn = e.target.closest('button');
            if (!btn) return;
            if (btn.dataset.count) {
                count = Number(btn.dataset.count);
                render();
                return;
            }
            const person = btn.closest('.multi-person');
            if (btn.dataset.act === 'item-add' && person) {
                const list = person.querySelector('.item-list');
                if (list.children.length >= MAX_ITEMS) return;
                list.insertAdjacentHTML('beforeend', itemRowHtml());
                list.lastElementChild.querySelector('.item-name').focus();
                save();
            } else if (btn.dataset.act === 'item-remove' && person) {
                const list = person.querySelector('.item-list');
                const row = btn.closest('.item-row');
                // 마지막 한 줄은 지우지 않고 비움
                if (list.children.length > 1) row.remove();
                else row.querySelectorAll('input').forEach((inp) => { inp.value = ''; });
                render();
            }
        });

        render();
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
        tabs.forEach((t) => t.addEventListener('click', () => {
            history.replaceState(null, '', t.dataset.tab === 'multi' ? '#multi' : location.pathname + location.search);
            show(t.dataset.tab);
        }));
        show(location.hash === '#multi' ? 'multi' : 'single');
    }

    mountMulti(document.getElementById('viewMulti'));
    mountTabs();

    window.PartyMulti = Object.freeze({ solve, received, sendFor });
})();
