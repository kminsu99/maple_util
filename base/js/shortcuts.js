/* ── 사이트 헤더 바로가기 ──
 * 사이트 헤더(header.site-header)의 홈 아이콘 링크 옆에 [⊕] 버튼과 사용자가 고른 서비스 바로가기를 붙인다.
 *  - [⊕]를 누르면 버튼 아래에 작은 창이 떠서 표시할 서비스를 체크 (체크하는 즉시 저장 · 반영)
 *    새로 체크한 바로가기는 맨 뒤에 붙고, 체크를 풀면 빠진다
 *  - 바로가기 버튼을 끌어서 순서 변경 (SortableJS, 터치는 길게 눌러 끌기 · 짧게 누르면 이동)
 *  - 창 바깥 클릭 · Esc · 창 크기 변경 시 닫힘
 * 서비스 페이지 <head>에서 defer로 불러오면 알아서 붙는다 (경로는 이 파일 위치 기준으로 계산).
 * 저장: localStorage 'maple_util_shortcuts' = 서비스 id 배열, 배열 순서 = 표시 순서 (JSON 형식, 모든 페이지 공용)
 * 끌기: 페이지에 SortableJS가 없으면 s/scheduler/js/Sortable.min.js를 불러와 쓴다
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

    // SortableJS 준비 (스케줄러 · 보스 · 체크리스트는 이미 불러옴, 나머지 페이지는 여기서 불러옴)
    function withSortable(cb) {
        if (window.Sortable) return cb();
        const tag = document.createElement('script');
        tag.src = new URL('s/scheduler/js/Sortable.min.js', ROOT).href;
        tag.onload = () => { if (window.Sortable) cb(); };
        document.head.append(tag);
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
            links.innerHTML = '';
            // 저장된 순서대로 표시
            load().forEach((id) => {
                const s = SERVICES.find((x) => x.id === id);
                const a = document.createElement('a');
                a.className = 'shortcut-link';
                a.href = urlOf(s).href;
                a.textContent = s.name;
                a.dataset.id = s.id;
                a.title = `${s.name} (끌어서 순서 변경)`;
                if (isCurrent(s)) a.setAttribute('aria-current', 'page');
                links.append(a);
            });
        }

        // 끌어서 순서 변경: 링크는 브라우저 기본 끌기(주소 끌기)와 겹치므로 forceFallback
        let justDragged = false;
        withSortable(() => {
            window.Sortable.create(links, {
                draggable: '.shortcut-link',
                forceFallback: true,
                delay: 200,
                delayOnTouchOnly: true,
                animation: 150,
                ghostClass: 'is-drag-ghost',
                onEnd: (e) => {
                    // 놓을 때 뒤따르는 클릭으로 페이지가 이동하지 않게
                    justDragged = true;
                    setTimeout(() => { justDragged = false; }, 0);
                    if (e.oldIndex === e.newIndex) return;
                    save([...links.querySelectorAll('.shortcut-link')].map((a) => a.dataset.id));
                },
            });
        });
        links.addEventListener('click', (e) => {
            if (justDragged) e.preventDefault();
        }, true);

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
            // 체크하면 맨 뒤에 추가, 풀면 빼기 (나머지 순서는 그대로)
            pop.addEventListener('change', (e) => {
                const box = e.target;
                const cur = load().filter((id) => id !== box.value);
                if (box.checked) cur.push(box.value);
                save(cur);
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
