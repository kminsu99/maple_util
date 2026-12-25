/* ── 사이트 헤더 바로가기 ──
 * 사이트 헤더(header.site-header)의 홈 아이콘 링크 옆에 [⊕] 버튼과 사용자가 고른 서비스 바로가기를 붙인다.
 *  - [⊕]를 누르면 버튼 아래에 작은 창이 떠서 표시할 서비스를 체크 (체크하는 즉시 저장 · 반영)
 *  - 창 바깥 클릭 · Esc · 창 크기 변경 시 닫힘
 * 서비스 페이지 <head>에서 defer로 불러오면 알아서 붙는다 (경로는 이 파일 위치 기준으로 계산).
 * 저장: localStorage 'maple_util_shortcuts' = 서비스 id 배열 (JSON 형식, 모든 페이지 공용)
 * 아이콘: base/img/circle-plus.svg (.icon-plus, base/css/base.css)
 */
(function () {
    'use strict';

    const KEY = 'maple_util_shortcuts';

    // 사이트 루트 (base/js/shortcuts.js 기준 두 단계 위)
    const ROOT = new URL('../../', document.currentScript.src);

    // 서비스 목록: 새 서비스는 여기에 한 줄 추가 (path는 사이트 루트 기준)
    const SERVICES = [
        { id: 'scheduler', name: '스케줄러', path: 's/scheduler/' },
        { id: 'boss_check', name: '보스 스케줄', path: 's/scheduler/boss/' },
        { id: 'checklist', name: '체크리스트', path: 's/checklist/' },
        { id: 'party', name: '파티 분배', path: 's/Calc/party/' },
        { id: 'artifact', name: '유니온 아티팩트', path: 's/Calc/artifact/' },
        { id: 'coin', name: '유니온 코인', path: 's/Calc/coin/' },
    ];

    function load() {
        try {
            const v = JSON.parse(localStorage.getItem(KEY) || '[]');
            return Array.isArray(v) ? v.filter((id) => SERVICES.some((s) => s.id === id)) : [];
        } catch (e) {
            return [];
        }
    }

    function save(ids) {
        try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch (e) { }
    }

    function urlOf(s) {
        return new URL(s.path, ROOT);
    }

    // 폴더 주소(…/scheduler/)와 …/scheduler/index.html 을 같은 페이지로 본다
    function samePath(p) {
        return p.replace(/index\.html$/, '');
    }

    function isCurrent(s) {
        return samePath(urlOf(s).pathname) === samePath(location.pathname);
    }

    function mount(header) {
        const bar = document.createElement('nav');
        bar.className = 'shortcut-bar';
        bar.setAttribute('aria-label', '바로가기');

        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'shortcut-add';
        addBtn.title = '바로가기 추가';
        addBtn.setAttribute('aria-label', '바로가기 추가');
        addBtn.setAttribute('aria-haspopup', 'dialog');
        addBtn.setAttribute('aria-expanded', 'false');
        addBtn.innerHTML = '<span class="icon icon-plus" aria-hidden="true"></span>';

        const links = document.createElement('span');
        links.className = 'shortcut-links';
        bar.append(links, addBtn);

        const back = header.querySelector('.back-link');
        if (back) back.after(bar);
        else header.prepend(bar);

        let pop = null;

        function renderLinks() {
            const ids = load();
            links.innerHTML = '';
            // 서비스 목록 순서대로 표시
            SERVICES.filter((s) => ids.includes(s.id)).forEach((s) => {
                const a = document.createElement('a');
                a.className = 'shortcut-link';
                a.href = urlOf(s).href;
                a.textContent = s.name;
                if (isCurrent(s)) a.setAttribute('aria-current', 'page');
                links.append(a);
            });
        }

        function close() {
            if (!pop) return;
            pop.remove();
            pop = null;
            addBtn.setAttribute('aria-expanded', 'false');
        }

        // 버튼 바로 아래 · 버튼 왼쪽 끝 기준, 화면 밖으로 나가지 않게
        function place() {
            const r = addBtn.getBoundingClientRect();
            const w = pop.offsetWidth;
            const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
            pop.style.left = `${left}px`;
            pop.style.top = `${r.bottom + 6}px`;
        }

        function open() {
            const ids = load();
            pop = document.createElement('div');
            pop.className = 'shortcut-pop';
            pop.setAttribute('role', 'dialog');
            pop.setAttribute('aria-label', '바로가기 추가');
            pop.innerHTML = '<div class="shortcut-pop-head">헤더에 표시할 바로가기</div>';
            SERVICES.forEach((s) => {
                const label = document.createElement('label');
                label.className = 'shortcut-opt';
                const box = document.createElement('input');
                box.type = 'checkbox';
                box.value = s.id;
                box.checked = ids.includes(s.id);
                label.append(box, document.createTextNode(s.name));
                if (isCurrent(s)) {
                    const cur = document.createElement('span');
                    cur.className = 'shortcut-cur';
                    cur.textContent = '현재';
                    label.append(cur);
                }
                pop.append(label);
            });
            pop.addEventListener('change', () => {
                save([...pop.querySelectorAll('input:checked')].map((b) => b.value));
                renderLinks();
            });
            document.body.append(pop);
            place();
            addBtn.setAttribute('aria-expanded', 'true');
            const first = pop.querySelector('input');
            if (first) first.focus();
        }

        addBtn.addEventListener('click', () => (pop ? close() : open()));
        document.addEventListener('click', (e) => {
            if (pop && !pop.contains(e.target) && !addBtn.contains(e.target)) close();
        });
        document.addEventListener('keydown', (e) => {
            if (pop && e.key === 'Escape') {
                close();
                addBtn.focus();
            }
        });
        window.addEventListener('resize', close);
        // 다른 탭에서 바꾸면 따라감
        window.addEventListener('storage', (e) => {
            if (e.key === KEY) renderLinks();
        });

        renderLinks();
    }

    const header = document.querySelector('header.site-header');
    if (header) mount(header);

    window.Shortcuts = Object.freeze({ SERVICES });
})();
