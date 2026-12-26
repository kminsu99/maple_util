/* ── 체크리스트: 화면 · 이벤트 ──
 * 카드마다 보기 · 편집 전환 (편집 버튼)
 *   보기: 체크 · 숫자 입력, 초기화 버튼 (다음 초기화까지 남은 시간 | 마지막 초기화 시각) / 편집: 제목 · 색 · 항목 수정, 이동 · 크기 조절, 카드 삭제
 * 도구 줄(보드 이름 · 보드 삭제)은 항상 표시, 카드 추가는 상단 메뉴 오른쪽 끝
 * 좁은 화면(900px 이하)은 CSS가 1열로 보여주고 이동 · 크기 손잡이를 숨김
 */
(function () {
    'use strict';

    const { esc } = Util;
    const $menu = document.getElementById('menu');
    const $tools = document.getElementById('tools');
    const $board = document.getElementById('board');
    const $toast = document.getElementById('toast');
    const $backupInput = document.getElementById('backupInput');

    let { state, checks } = ClStore.load();
    const editing = new Set();   // 편집 중인 카드 id

    /* ════════════════ 공통 ════════════════ */

    let toastTimer = null;
    function toast(message) {
        $toast.textContent = message;
        $toast.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { $toast.hidden = true; }, 3500);
    }

    const SAVE_FAIL = '저장에 실패했습니다 (저장 공간 부족 또는 사생활 보호 모드)';
    const saveState = () => { if (!ClStore.saveState(state)) toast(SAVE_FAIL); };
    const saveChecks = () => { if (!ClStore.saveChecks(checks)) toast(SAVE_FAIL); };

    const board = () => state.boards.find((b) => b.id === state.activeBoard);
    const cardOf = (el) => {
        const box = el.closest('[data-card]');
        return box && board().cards.find((c) => c.id === box.dataset.card);
    };
    const itemOf = (el) => {
        const id = el.closest('[data-item]').dataset.item;
        return cardOf(el).items.find((i) => i.id === id);
    };
    const cardEl = (id) => $board.querySelector(`[data-card="${id}"]`);

    /* ════════════════ 화면 ════════════════ */

    function menuHtml() {
        const tabs = state.boards.map((b) => {
            const on = b.id === state.activeBoard;
            return `<button type="button" class="top-btn${on ? ' is-active' : ''}" data-act="tab" data-board="${b.id}"${on ? ' aria-current="true"' : ''}>${esc(b.name)}</button>`;
        }).join('');
        return `
            <div class="cl-tabs">${tabs}</div>
            <button type="button" class="add-btn" data-act="board-add" title="보드 추가" aria-label="보드 추가"><span class="icon icon-plus" aria-hidden="true"></span></button>
            <span class="menu-sep"></span>
            <button type="button" class="top-btn" data-act="export" title="모든 보드와 체크 상태를 JSON 파일로 저장">백업</button>
            <button type="button" class="top-btn" data-act="import" title="백업 JSON 파일로 현재 데이터를 덮어씀">불러오기</button>
            <button type="button" class="top-btn" data-act="card-add">카드 추가</button>`;
    }

    function toolsHtml() {
        return `
            <label class="tool-name">보드 이름 <input type="text" class="cl-input" data-field="board-name" maxlength="30" value="${esc(board().name)}"></label>
            <button type="button" class="btn is-danger" data-act="board-del">보드 삭제</button>`;
    }

    // '3일 4시간 후 초기화' (지정일이 지났으면 '초기화 날짜 지남')
    function resetText(card) {
        const next = ClStore.nextResetAt(card);
        if (next) return Reset.untilText(new Date(next)) + ' 초기화';
        return card.resetDate ? '초기화 날짜 지남' : '초기화 날짜 없음';
    }

    // 주기 이름: 지정일은 '1월 8일'
    function resetName(card) {
        if (card.reset !== 'once' || !card.resetDate) return ClStore.RESETS[card.reset].name;
        const [, m, d] = card.resetDate.split('-').map(Number);
        return `${m}월 ${d}일`;
    }

    // 초기화 버튼 누른 시각: '마지막 초기화 26일 14시' (없으면 '-')
    function resetAtText(card) {
        const ms = ClStore.resetAtOf(checks, card);
        if (!ms) return '마지막 초기화 -';
        const d = new Date(ms);
        return `마지막 초기화 ${d.getDate()}일 ${d.getHours()}시`;
    }

    // 편집 버튼: 보기 ↔ 편집 (보기 · 편집 모두 카드 머리 맨 오른쪽)
    function editBtnHtml(on) {
        const label = on ? '편집 완료' : '카드 편집';
        return `<button type="button" class="icon-btn${on ? ' is-active' : ''}" data-act="card-edit" title="${label}" aria-label="${label}" aria-pressed="${on}"><span class="icon icon-pencil" aria-hidden="true"></span></button>`;
    }

    function progressText(card) {
        const done = card.items.filter((i) => ClStore.isDone(checks, card, i)).length;
        return `${done} / ${card.items.length}`;   // 숫자형 '/ 최대치'와 같은 띄어쓰기
    }

    // 체크형: [체크박스] 할 일 / 숫자형: [완료 표시] 할 일 ··· [입력칸] / 최대치
    function viewItemHtml(card, item) {
        const done = ClStore.isDone(checks, card, item);
        const cls = done ? ' class="is-done"' : '';
        const name = `<span class="item-text">${esc(item.text)}</span>`;
        if (item.type === 'check') {
            return `
            <li data-item="${item.id}"${cls}><label><input type="checkbox" data-field="check"${done ? ' checked' : ''}>${name}</label></li>`;
        }
        return `
            <li data-item="${item.id}"${cls}><label>
                <span class="count-mark" aria-hidden="true"></span>${name}
                <span class="count-box"><input type="text" inputmode="numeric" class="cl-input count-input" data-field="count" maxlength="${ClStore.MAX_DIGITS}" autocomplete="off" placeholder="0" value="${ClStore.valueOf(checks, card, item) || ''}"><span class="count-max">/ ${item.max}</span></span>
            </label></li>`;
    }

    function viewCardHtml(card) {
        const reset = ClStore.RESETS[card.reset];
        const items = card.items.map((i) => viewItemHtml(card, i)).join('');
        return `
            <div class="card-head">
                <h2>${esc(card.title || '제목 없음')}</h2>
                <span class="card-progress">${progressText(card)}</span>
                <button type="button" class="auto-btn" data-act="card-auto" title="자동초기화 ${card.auto ? '켜짐' : '꺼짐'} (누르면 ${card.auto ? '끔' : '켬'})" aria-pressed="${!!card.auto}">자동</button>
                <button type="button" class="icon-btn" data-act="card-reset" title="초기화 (체크를 모두 비움)" aria-label="초기화"><span class="icon icon-reset" aria-hidden="true"></span></button>
                ${editBtnHtml(false)}
            </div>
            <p class="card-reset" title="${reset.desc}">${resetName(card)} · <span class="reset-left">${resetText(card)}</span> | <span title="${Util.fmtDateTime(ClStore.resetAtOf(checks, card))}">${resetAtText(card)}</span></p>
            <ul class="card-items">${items || '<li class="muted">항목 없음</li>'}</ul>`;
    }

    function editCardHtml(card) {
        const colors = Object.entries(ClStore.COLORS).map(([key, c]) =>
            `<button type="button" class="color-btn" style="--sw:${c.css}" data-act="color" data-color="${key}" title="${c.name}" aria-label="${c.name}" aria-pressed="${key === card.color}"></button>`).join('');
        const resets = Object.entries(ClStore.RESETS).map(([key, r]) =>
            `<option value="${key}"${key === card.reset ? ' selected' : ''} title="${r.desc}">${r.name}</option>`).join('');
        const items = card.items.map((i) => `
            <li data-item="${i.id}">
                <span class="icon icon-drag item-drag" title="끌어서 순서 변경" aria-hidden="true"></span>
                <input type="text" class="cl-input" data-field="item" maxlength="200" placeholder="할 일 (Enter: 다음 항목)" aria-label="할 일" value="${esc(i.text)}">
                ${i.type === 'count'
        ? `<label class="item-max">최대 <input type="text" inputmode="numeric" class="cl-input count-input" data-field="item-max" maxlength="${ClStore.MAX_DIGITS}" autocomplete="off" value="${i.max}"></label>`
        : '<span class="item-max" aria-hidden="true"></span>'}
                <button type="button" class="x-btn" data-act="item-del" title="항목 삭제" aria-label="항목 삭제"><span class="icon icon-x" aria-hidden="true"></span></button>
            </li>`).join('');
        return `
            <div class="card-head">
                <button type="button" class="card-move" data-drag="move" title="끌어서 이동 (키보드: 방향키)" aria-label="카드 이동 (방향키)"><span class="icon icon-drag" aria-hidden="true"></span></button>
                <input type="text" class="cl-input card-title" data-field="title" maxlength="60" placeholder="카드 제목" aria-label="카드 제목" value="${esc(card.title)}">
                <button type="button" class="x-btn" data-act="card-del" title="카드 삭제" aria-label="카드 삭제"><span class="icon icon-x" aria-hidden="true"></span></button>
                ${editBtnHtml(true)}
            </div>
            <div class="card-body">
                <div class="card-opts">
                    <span class="color-list" role="group" aria-label="카드 색">${colors}</span>
                    <select class="cl-input" data-field="reset" aria-label="초기화 주기">${resets}</select>
                    ${card.reset === 'once' ? `<input type="date" class="cl-input" data-field="reset-date" aria-label="초기화 날짜" value="${card.resetDate || ''}">` : ''}
                </div>
                <ul class="card-items">${items}</ul>
                <div class="item-adds">
                    <button type="button" class="btn btn-sm" data-act="item-add" data-type="check" title="눌러서 완료 표시하는 항목">+ 체크형</button>
                    <button type="button" class="btn btn-sm" data-act="item-add" data-type="count" title="숫자를 입력하는 항목, 최대치 이상이면 완료">+ 숫자형</button>
                </div>
            </div>
            <button type="button" class="card-resize" data-drag="resize" title="끌어서 크기 조절 (키보드: 방향키)" aria-label="카드 크기 조절 (방향키)"></button>`;
    }

    const posStyle = (r) => `--x:${r.x + 1};--y:${r.y + 1};--w:${r.w};--h:${r.h}`;

    function boardHtml() {
        const cards = [...board().cards].sort(ClLayout.byPosition);   // 1열 화면 · Tab 이동 순서
        if (!cards.length) {
            return '<div class="cl-empty"><p>아직 카드가 없습니다.</p><button type="button" class="btn is-primary" data-act="card-add">카드 추가</button></div>';
        }
        const any = cards.some((c) => editing.has(c.id));
        return `<div class="cl-grid${any ? ' has-editing' : ''}">${cards.map((c) => {
            const on = editing.has(c.id);
            return `
            <section class="cl-card${on ? ' is-editing' : ''}" data-card="${c.id}" style="${posStyle(c)};--cc:${ClStore.COLORS[c.color].css}">${on ? editCardHtml(c) : viewCardHtml(c)}</section>`;
        }).join('')}</div>`;
    }

    // 화면을 다시 그린 뒤 focus(선택자)로 입력 위치를 옮김
    function render(focus) {
        $menu.innerHTML = menuHtml();
        $tools.innerHTML = toolsHtml();
        sortables.forEach((s) => s.destroy());
        sortables = [];
        $board.innerHTML = boardHtml();
        mountSortables();
        const el = focus && document.querySelector(focus);
        if (el) el.focus();
    }

    /* ════════════════ 항목 순서 (SortableJS) ════════════════ */

    let sortables = [];

    function mountSortables() {
        if (typeof Sortable === 'undefined') return;
        $board.querySelectorAll('.is-editing .card-items').forEach((ul) => {
            sortables.push(Sortable.create(ul, {
                draggable: 'li[data-item]',
                handle: '.item-drag',
                animation: 150,
                ghostClass: 'is-drag-ghost',
                onEnd: () => {
                    const card = cardOf(ul);
                    if (!card) return;
                    const order = [...ul.querySelectorAll('[data-item]')].map((li) => li.dataset.item);
                    card.items.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
                    saveState();
                },
            }));
        });
    }

    /* ════════════════ 카드 이동 · 크기 조절 ════════════════ */

    // 끄는 동안 저장 데이터는 그대로 두고 화면 위치만 바꿈 → 놓을 때 저장, Esc면 원래대로
    let drag = null;

    function showRects(rects) {
        Object.entries(rects).forEach(([id, r]) => {
            const el = cardEl(id);
            ['x', 'y'].forEach((k) => el.style.setProperty('--' + k, r[k] + 1));
            ['w', 'h'].forEach((k) => el.style.setProperty('--' + k, r[k]));
        });
    }

    function applyRects(rects) {
        board().cards.forEach((c) => Object.assign(c, rects[c.id]));
        saveState();
    }

    function startDrag(e, handle) {
        const card = cardOf(handle);
        const mode = handle.dataset.drag;
        const grid = $board.querySelector('.cl-grid');
        const box = cardEl(card.id).getBoundingClientRect();
        const css = getComputedStyle(grid);
        const gap = parseFloat(css.columnGap);
        e.preventDefault();
        handle.focus();
        handle.setPointerCapture(e.pointerId);
        drag = {
            mode, card, grid, gap,
            stepX: (grid.clientWidth + gap) / ClLayout.COLS,
            stepY: parseFloat(css.gridAutoRows) + gap,
            // 이동: 카드 왼쪽 위에서 잡은 지점까지, 크기: 카드 오른쪽 아래에서 잡은 지점까지
            grabX: e.clientX - (mode === 'move' ? box.left : box.right),
            grabY: e.clientY - (mode === 'move' ? box.top : box.bottom),
            px: e.clientX, py: e.clientY,
            rects: null, frame: 0,
        };
        cardEl(card.id).classList.add('is-dragging');
        grid.classList.add('is-dragging');
        drag.frame = requestAnimationFrame(tick);
    }

    function updateDrag() {
        const { mode, card, grid, gap, stepX, stepY, grabX, grabY, px, py } = drag;
        const g = grid.getBoundingClientRect();   // 스크롤해도 맞게 매번 다시 읽음
        const left = px - grabX - g.left;
        const top = py - grabY - g.top;
        const rect = mode === 'move'
            ? { x: Math.round(left / stepX), y: Math.round(top / stepY), w: card.w, h: card.h }
            : {
                x: card.x, y: card.y,
                w: Math.min(ClLayout.COLS - card.x, Math.round((left + gap) / stepX) - card.x),
                h: Math.round((top + gap) / stepY) - card.y,
            };
        drag.rects = ClLayout.place(board().cards, card.id, rect);
        showRects(drag.rects);
    }

    // 화면 위 · 아래 끝으로 끌고 있으면 자동 스크롤 (움직이기 전에는 스크롤 안 함)
    function tick() {
        if (!drag) return;
        const EDGE = 50;
        if (drag.moved && drag.py > window.innerHeight - EDGE) window.scrollBy(0, 10);
        else if (drag.moved && drag.py < EDGE) window.scrollBy(0, -10);
        updateDrag();
        drag.frame = requestAnimationFrame(tick);
    }

    function endDrag(keep) {
        if (!drag) return;
        const { card, mode } = drag;
        cancelAnimationFrame(drag.frame);
        if (keep) {
            updateDrag();
            applyRects(drag.rects);
        }
        drag = null;
        render(`[data-card="${card.id}"] [data-drag="${mode}"]`);
    }

    $board.addEventListener('pointerdown', (e) => {
        const handle = e.target.closest('[data-drag]');
        if (handle && e.button === 0 && !drag) startDrag(e, handle);
    });
    $board.addEventListener('pointermove', (e) => {
        if (!drag) return;
        drag.px = e.clientX;
        drag.py = e.clientY;
        drag.moved = true;
    });
    $board.addEventListener('pointerup', (e) => {
        if (!drag) return;
        drag.px = e.clientX;
        drag.py = e.clientY;
        endDrag(true);
    });
    $board.addEventListener('pointercancel', () => endDrag(false));

    const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

    // 손잡이에 포커스가 있을 때 방향키로 한 칸씩
    function nudge(handle, [dx, dy]) {
        const card = cardOf(handle);
        const { x, y, w, h } = card;
        const mode = handle.dataset.drag;
        const rect = mode === 'move'
            ? { x: x + dx, y: y + dy, w, h }
            : { x, y, w: Math.min(ClLayout.COLS - x, w + dx), h: h + dy };
        applyRects(ClLayout.place(board().cards, card.id, rect));
        render(`[data-card="${card.id}"] [data-drag="${mode}"]`);
    }

    /* ════════════════ 보드 · 카드 · 항목 ════════════════ */

    // 카드 편집을 끝낼 때 빈 항목 정리
    function tidyCard(card) {
        card.items = card.items.filter((i) => i.text.trim());
    }

    // 보드를 옮길 때: 편집 중인 카드 모두 끝내고 빈 보드 이름 정리
    function tidyBoard() {
        const b = board();
        b.cards.filter((c) => editing.has(c.id)).forEach(tidyCard);
        editing.clear();
        b.name = b.name.trim() || '보드';
    }

    // after가 있으면 그 항목 바로 뒤에, 없으면 맨 끝에
    function addItem(card, type, after) {
        const item = ClStore.newItem(type, after && after.max);
        const at = after ? card.items.indexOf(after) + 1 : card.items.length;
        card.items.splice(at, 0, item);
        saveState();
        render(`[data-item="${item.id}"] input`);
    }

    const ACTIONS = {
        tab(el) {
            tidyBoard();
            state.activeBoard = el.dataset.board;
            saveState();
            render('[data-act="tab"][aria-current]');
        },
        'board-add'() {
            tidyBoard();
            const b = ClStore.newBoard('새 보드');
            state.boards.push(b);
            state.activeBoard = b.id;
            saveState();
            render('[data-field="board-name"]');
            $tools.querySelector('[data-field="board-name"]').select();
        },
        'board-del'() {
            const b = board();
            if (!confirm(`'${b.name}' 보드를 삭제할까요?\n카드 ${b.cards.length}개와 체크 상태가 모두 지워지며 되돌릴 수 없습니다.`)) return;
            b.cards.forEach((c) => delete checks[c.id]);
            state.boards = state.boards.filter((x) => x !== b);
            if (!state.boards.length) state.boards.push(ClStore.newBoard('내 체크리스트'));
            state.activeBoard = state.boards[0].id;
            editing.clear();
            saveState();
            saveChecks();
            render();
        },
        'card-edit'(el) {
            const card = cardOf(el);
            if (editing.has(card.id)) {
                tidyCard(card);
                editing.delete(card.id);
                saveState();
            } else {
                editing.add(card.id);
            }
            render(`[data-card="${card.id}"] [data-act="card-edit"]`);
        },
        'card-reset'(el) {
            const card = cardOf(el);
            ClStore.resetCard(checks, card);
            saveChecks();
            render(`[data-card="${card.id}"] [data-act="card-reset"]`);
        },
        'card-auto'(el) {
            const card = cardOf(el);
            ClStore.setAuto(card, !card.auto);
            saveState();
            render(`[data-card="${card.id}"] [data-act="card-auto"]`);
        },
        'card-add'() {
            const card = ClStore.newCard(board().cards);
            board().cards.push(card);
            editing.add(card.id);
            saveState();
            render(`[data-card="${card.id}"] [data-field="title"]`);
        },
        'card-del'(el) {
            const card = cardOf(el);
            if (!confirm(`'${card.title || '제목 없음'}' 카드를 삭제할까요?\n항목과 체크 상태가 지워지며 되돌릴 수 없습니다.`)) return;
            board().cards = board().cards.filter((c) => c !== card);
            editing.delete(card.id);
            delete checks[card.id];
            saveState();
            saveChecks();
            render();
        },
        color(el) {
            const card = cardOf(el);
            card.color = el.dataset.color;
            saveState();
            render(`[data-card="${card.id}"] [data-color="${card.color}"]`);
        },
        'item-add'(el) { addItem(cardOf(el), el.dataset.type); },
        'item-del'(el) {
            const card = cardOf(el);
            const item = itemOf(el);
            card.items = card.items.filter((i) => i !== item);
            if (checks[card.id]) delete checks[card.id].done[item.id];
            saveState();
            saveChecks();
            render(`[data-card="${card.id}"] [data-act="item-add"]`);
        },
        export() {
            Util.downloadText(`checklist_backup_${Util.dateStamp()}.json`, ClStore.toBackup(state, checks), 'application/json');
        },
        import() { $backupInput.click(); },
    };

    async function importBackup(file) {
        let data;
        try {
            data = ClStore.fromBackup(await file.text());
        } catch (e) {
            alert('JSON 파일을 읽지 못했습니다.');
            return;
        }
        if (!data) {
            alert('체크리스트 백업 파일이 아닙니다.');
            return;
        }
        if (!confirm(`백업 데이터(보드 ${data.state.boards.length}개)로 현재 데이터를 덮어씁니다.\n현재 데이터는 사라집니다. 계속할까요?`)) return;
        ({ state, checks } = data);
        editing.clear();
        render();
        toast('백업을 불러왔습니다');
        saveState();
        saveChecks();
    }

    /* ════════════════ 이벤트 ════════════════ */

    document.addEventListener('click', (e) => {
        const el = e.target.closest('[data-act]');
        if (el && !drag) ACTIONS[el.dataset.act](el);
    });

    // 체크 · 숫자 입력 저장: 다시 그리지 않고 완료 표시와 진행도만 바꿈 (입력 위치 유지)
    function setValue(el, value) {
        const card = cardOf(el);
        const item = itemOf(el);
        ClStore.setValue(checks, card, item.id, value);
        saveChecks();
        el.closest('[data-item]').classList.toggle('is-done', ClStore.isDone(checks, card, item));
        cardEl(card.id).querySelector('.card-progress').textContent = progressText(card);
    }

    // 숫자만 n자리까지 남기고 정수로 (비었으면 null)
    function digits(el, n) {
        const only = el.value.replace(/[^0-9]/g, '').slice(0, n);
        if (only !== el.value) el.value = only;
        return Util.digitsInt(only, n);
    }

    // 글자 입력은 다시 그리지 않고 저장만 (입력 위치 유지)
    document.addEventListener('input', (e) => {
        const el = e.target;
        const field = el.dataset.field;
        if (field === 'count') {
            setValue(el, digits(el, ClStore.MAX_DIGITS));
            return;
        }
        if (field === 'board-name') {
            board().name = el.value;
            $menu.querySelector('[data-act="tab"][aria-current]').textContent = el.value.trim() || '보드';
        } else if (field === 'title') {
            cardOf(el).title = el.value;
        } else if (field === 'item') {
            itemOf(el).text = el.value;
        } else if (field === 'item-max') {
            const max = digits(el, ClStore.MAX_DIGITS);
            if (max) itemOf(el).max = max;   // 비었거나 0이면 이전 값 유지
        } else {
            return;
        }
        saveState();
    });

    $board.addEventListener('change', (e) => {
        const el = e.target;
        const card = cardOf(el);
        if (el.dataset.field === 'reset') {
            card.reset = el.value;
            if (card.reset === 'once' && !card.resetDate) card.resetDate = ClStore.tomorrow();
            if (card.auto) ClStore.setAuto(card, true);
            saveState();
            render(`[data-card="${card.id}"] [data-field="reset"]`);   // 지정일 날짜 칸 보이기 · 숨기기
        } else if (el.dataset.field === 'reset-date') {
            if (!ClStore.dateAt(el.value)) {   // 지운 경우 이전 날짜로
                el.value = card.resetDate || '';
                return;
            }
            card.resetDate = el.value;
            if (card.auto) ClStore.setAuto(card, true);
            saveState();
        } else if (el.dataset.field === 'check') {
            setValue(el, el.checked);
        } else if (el.dataset.field === 'item-max') {
            el.value = itemOf(el).max;
        }
    });

    document.addEventListener('keydown', (e) => {
        if (drag) {
            if (e.key === 'Escape') endDrag(false);
            return;
        }
        const el = e.target;
        if (!el.dataset) return;
        if (el.dataset.drag && ARROWS[e.key]) {
            e.preventDefault();
            nudge(el, ARROWS[e.key]);
        } else if (el.dataset.field === 'item' && e.key === 'Enter' && !e.isComposing && el.value.trim()) {
            // isComposing: 한글 조합을 끝내는 Enter는 무시
            e.preventDefault();
            const item = itemOf(el);
            addItem(cardOf(el), item.type, item);   // 같은 종류로 이어서
        }
    });

    $backupInput.addEventListener('change', () => {
        const file = $backupInput.files[0];
        $backupInput.value = '';
        if (file) importBackup(file);
    });

    // 다른 탭에서 바뀐 내용 반영 (key가 null이면 저장소 전체 비움)
    window.addEventListener('storage', (e) => {
        if (e.key !== null && e.key !== ClStore.KEY && e.key !== ClStore.CHECKS_KEY) return;
        endDrag(false);
        const active = state.activeBoard;
        ({ state, checks } = ClStore.load());
        if (state.boards.some((b) => b.id === active)) state.activeBoard = active;   // 보던 보드 유지
        render();
    });

    // 자동초기화 확인 (비운 카드가 있으면 다시 그림), 없으면 다음 초기화까지 남은 시간만 갱신
    function refreshReset() {
        if (ClStore.autoReset(state, checks)) {
            saveChecks();
            render();
            return;
        }
        $board.querySelectorAll('.reset-left').forEach((el) => { el.textContent = resetText(cardOf(el)); });
    }
    setInterval(refreshReset, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshReset(); });

    Theme.mount(document.getElementById('btnTheme'));
    if (ClStore.autoReset(state, checks)) saveChecks();   // 페이지를 닫아 둔 동안 지난 초기화
    render();
})();
