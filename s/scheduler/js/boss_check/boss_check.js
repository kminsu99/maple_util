/* ── 보스 체크 페이지 진입점: 상태 · 동작 · 이벤트 연결 ──
 * 상태(state)는 이 파일만 바꾸고, 바꾼 뒤에는 commit()(저장 + 다시 그리기)
 * 의존: page_header.js, boss_check/bc_*.js
 */
(function () {
    'use strict';

    const { LIMITS } = BcData;

    let state = BcStore.load();
    // 현재 화면: summary | profile | paste | backup | settings
    let view = state.activeProfile ? 'profile' : 'summary';

    const $menu = document.getElementById('menu');
    const $view = document.getElementById('view');
    const $toast = document.getElementById('toast');
    const $backupInput = document.getElementById('backupInput');

    /* ════════════════ 공통 ════════════════ */

    let toastTimer = null;
    function toast(message) {
        $toast.textContent = message;
        $toast.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => { $toast.hidden = true; }, 3500);
    }

    // 붙여넣은 원본 텍스트는 저장하지 않고 파싱 결과(state)만 저장
    function saveState() {
        if (!BcStore.save(state)) toast('저장에 실패했습니다 (저장 공간 부족 또는 사생활 보호 모드)');
    }

    const live = BcLive.create({ profiles: () => state.profiles, onUpdate: render, onDone: () => { saveState(); render(); } });

    // 묶기 선택 (저장 안 함): { [프로파일 이름]: Set(행 키) }
    const pickSets = {};
    const picks = (name) => (pickSets[name] = pickSets[name] || new Set());
    // 묶기 중인 프로파일 이름 (저장 안 함)
    const pickMode = new Set();
    const picking = (name) => pickMode.has(name);
    // 클리어한 보스 목록을 펼친 프로파일 이름 (저장 안 함, 기본 접힘)
    const clearedOpenSet = new Set();
    const clearedOpen = (name) => clearedOpenSet.has(name);
    // 편집 중인 묶음 '프로파일 이름|묶음 id' (저장 안 함)
    const editSet = new Set();
    const editingGroup = (name, gid) => editSet.has(`${name}|${gid}`);
    // 메뉴 [+ 추가] 목록을 펼쳤는지 (저장 안 함)
    let adding = false;

    function render() {
        if (view === 'profile' && !state.profiles[state.activeProfile]) view = 'summary';
        if (!BcView.VIEWS[view]) view = 'summary';
        const ctx = { state, view, live, picks, picking, clearedOpen, editingGroup, adding, addables };
        $menu.innerHTML = BcView.menuHtml(ctx);
        destroySortables();
        $view.innerHTML = BcView.VIEWS[view](ctx);
        mountSortables();
    }

    function commit() {
        saveState();
        render();
    }

    function showView(next) {
        view = next;
        render();
    }

    function openProfile(name) {
        state.activeProfile = name;
        view = 'profile';
        commit();
        window.scrollTo(0, 0);
    }

    // 버튼 · 입력칸이 속한 프로파일 (data-profile 박스 기준)
    function profileOf(el) {
        const box = el.closest('[data-profile]');
        return box ? state.profiles[box.dataset.profile] || null : null;
    }

    // 행의 { p, row 키, conf(없으면 기본값으로 만들어 둠) }
    function rowCtx(el) {
        const tr = el.closest('tr[data-row]');
        const p = profileOf(el);
        if (!tr || !p) return null;
        const rowKey = tr.dataset.row;
        if (!p.rows[rowKey]) p.rows[rowKey] = BcStore.normalizeRow(null);
        return { p, rowKey, conf: p.rows[rowKey] };
    }

    // 묶음 머리 줄 기준 { p, gid, group }
    function groupCtx(el) {
        const tbody = el.closest('tbody[data-group]');
        const p = profileOf(el);
        const gid = tbody && tbody.dataset.group;
        if (!p || !gid || !p.groups[gid]) return null;
        return { p, gid, group: p.groups[gid] };
    }

    /* ════════════════ 보스 순서 (드래그 앤 드롭, SortableJS) ════════════════ */

    let sortables = [];

    function destroySortables() {
        sortables.forEach((s) => s.destroy());
        sortables = [];
    }

    // 놓으면 표의 행 순서(기본 순서 번호)를 profile.order에 저장 (묶음 보스는 묶음 자리에 이어서)
    function saveOrder(table) {
        const p = profileOf(table);
        if (!p) return;
        const indices = [...table.querySelectorAll('tr[data-idx]')].map((tr) => Number(tr.dataset.idx));
        p.order = BcStore.orderFrom(indices);
        commit();
    }

    const FILTER = 'input, button, .rate-pop';
    const sortOpts = (table, extra) => Object.assign({
        preventOnFilter: false,
        animation: 150,
        ghostClass: 'is-drag-ghost',
        // 다른 묶음으로 옮긴 경우는 onAdd(joinGroup)에서 저장
        onEnd: (e) => { if (e.from === e.to && e.oldIndex !== e.newIndex) saveOrder(table); },
    }, extra);

    // 묶기 중 끌어서 기존 묶음에 넣기: 놓은 보스 줄을 그 묶음으로 (원래 묶음이 1개만 남으면 해제), 놓은 자리로 순서 저장
    function joinGroup(table, e) {
        const p = profileOf(table);
        const rowKey = e.item.dataset.row;
        const gid = e.to.dataset.group;
        if (!p || !rowKey || !p.groups[gid]) return;
        if (!p.rows[rowKey]) p.rows[rowKey] = BcStore.normalizeRow(null);
        p.rows[rowKey].group = gid;
        picks(p.name).delete(rowKey);
        dropSmallGroups(p);
        saveOrder(table);
    }

    // 상단 메뉴 프로파일 탭(캐릭 이름) 순서: 놓으면 state.profiles 키 순서를 바꿔 저장 (전체 요약 순서도 같이)
    function saveProfileOrder(tabs) {
        const names = [...tabs.querySelectorAll('[data-act="tab"]')].map((b) => b.dataset.name);
        state.profiles = Object.fromEntries(names.filter((n) => state.profiles[n]).map((n) => [n, state.profiles[n]]));
        commit();
    }

    // 표: 항목(tbody: 보스 한 줄 또는 묶음 전체)을 끌기, 월간은 고정 (is-sortable 없음)
    // 묶음 안: 보스 줄만 묶음 안에서 끌기 (묶음 머리 줄을 끌면 묶음 전체)
    // 입력칸 · 버튼 · 내 배율 목록에서는 끌기 시작 안 함
    function mountSortables() {
        if (typeof Sortable === 'undefined') return;
        // 프로파일 탭: 버튼은 브라우저 기본 끌기가 안 되는 경우가 있어 forceFallback, 끌고 놓으면 클릭(탭 전환)은 무시됨
        //  터치는 길게 눌러야 끌기 (짧게 누르면 탭 전환)
        const tabs = $menu.querySelector('.bc-tabs');
        if (tabs) {
            sortables.push(Sortable.create(tabs, {
                draggable: '[data-act="tab"]',
                forceFallback: true,
                delay: 200,
                delayOnTouchOnly: true,
                animation: 150,
                ghostClass: 'is-drag-ghost',
                onEnd: (e) => { if (e.oldIndex !== e.newIndex) saveProfileOrder(tabs); },
            }));
        }
        $view.querySelectorAll('.boss-table').forEach((table, i) => {
            // 묶기 중: 보스 줄(묶음 밖 · 묶음 안)을 끌어 다른 묶음에 넣을 수 있음 (묶음 밖 줄 끼리는 순서 변경 없음)
            const picking = table.classList.contains('is-picking');
            const dnd = `bc-join-${i}`;
            sortables.push(Sortable.create(table, sortOpts(table, {
                draggable: 'tbody.is-sortable',
                filter: FILTER + ', tr.is-member' + (picking ? ', tbody.is-sortable:not(.is-group) > tr' : ''),
            })));
            table.querySelectorAll('tbody.is-group').forEach((tbody) => {
                sortables.push(Sortable.create(tbody, sortOpts(table, Object.assign({
                    draggable: 'tr.is-member',
                    filter: FILTER,
                }, picking ? { group: { name: dnd, pull: true, put: true }, onAdd: (e) => joinGroup(table, e) } : {}))));
            });
            if (!picking) return;
            table.querySelectorAll('tbody.is-sortable:not(.is-group)').forEach((tbody) => {
                sortables.push(Sortable.create(tbody, sortOpts(table, {
                    draggable: 'tr',
                    filter: FILTER,
                    group: { name: dnd, pull: true, put: false },
                })));
            });
        });
    }

    function resetOrder(el) {
        const p = profileOf(el);
        if (!p) return;
        p.order = BcStore.DEFAULT_ORDER;
        commit();
    }

    /* ════════════════ 보스 묶음 ════════════════ */

    // 묶음 보스가 2개 미만이면 묶음 해제
    function dropSmallGroups(p) {
        Object.keys(p.groups).forEach((gid) => {
            const members = Object.values(p.rows).filter((r) => r.group === gid);
            if (members.length >= 2) return;
            members.forEach((r) => { r.group = null; });
            delete p.groups[gid];
        });
    }

    // 고른 보스 → 묶음 (고른 보스 중 묶음 보스가 있으면 그 묶음으로 합침)
    function makeGroup(el) {
        const p = profileOf(el);
        if (!p) return;
        const set = picks(p.name);
        const keys = live.rows(p).filter((r) => !r.monthly && set.has(r.rowKey)).map((r) => r.rowKey);
        const rowsOf = (gid) => Object.keys(p.rows).filter((k) => p.rows[k].group === gid);
        const current = Array.from(new Set(keys.map((k) => p.rows[k] && p.rows[k].group).filter((g) => g && p.groups[g])));
        const members = new Set(keys.concat(...current.map(rowsOf)));
        // 고른 보스가 없으면 변경 없음 → [취소]와 같음
        if (!keys.length) {
            setPicking(el, false);
            return;
        }
        if (members.size < 2) {
            toast('왼쪽 [묶기] 칸에서 보스를 2개 이상 고르세요');
            return;
        }
        const gid = current[0] || BcGroup.newId(p);
        if (!p.groups[gid]) p.groups[gid] = { name: BcGroup.newName(p), manualSec: null, folded: false, color: BcStore.nextGroupColor(p.groups) };
        current.slice(1).forEach((g) => delete p.groups[g]);
        members.forEach((k) => {
            if (!p.rows[k]) p.rows[k] = BcStore.normalizeRow(null);
            p.rows[k].group = gid;
        });
        set.clear();
        pickMode.delete(p.name);
        commit();
    }

    function toggleCleared(el) {
        const p = profileOf(el);
        if (!p) return;
        if (clearedOpenSet.has(p.name)) clearedOpenSet.delete(p.name);
        else clearedOpenSet.add(p.name);
        render();
    }

    // 묶기 시작 · 취소: 묶기 칸 표시 전환 (취소하면 고른 보스도 비움)
    function setPicking(el, on) {
        const p = profileOf(el);
        if (!p) return;
        if (on) pickMode.add(p.name);
        else {
            pickMode.delete(p.name);
            picks(p.name).clear();
        }
        render();
    }

    function leaveGroup(el) {
        const ctx = rowCtx(el);
        if (!ctx) return;
        ctx.conf.group = null;
        dropSmallGroups(ctx.p);
        commit();
    }

    // 묶음 보스 줄 접기 · 펼치기 (저장)
    function toggleGroupFold(el) {
        const ctx = groupCtx(el);
        if (!ctx) return;
        ctx.group.folded = !ctx.group.folded;
        commit();
    }

    // 묶음 편집 시작 · 끝 ([편집]을 눌렀을 때만 이름 · 색 변경)
    function setGroupEdit(el, on) {
        const ctx = groupCtx(el);
        if (!ctx) return;
        const key = `${ctx.p.name}|${ctx.gid}`;
        if (on) editSet.add(key);
        else editSet.delete(key);
        render();
    }

    // 빈 이름은 무시 (원래 이름 유지)
    // 저장만 하고 다시 그리지 않음: 입력칸에서 바로 [완료]를 누를 때 버튼이 사라지지 않게 ([완료]에서 그림)
    function renameGroup(el) {
        const ctx = groupCtx(el);
        if (!ctx) return;
        const name = el.value.trim();
        if (name) ctx.group.name = name;
        saveState();
    }

    function setGroupColor(el, value) {
        const ctx = groupCtx(el);
        const color = BcStore.normalizeColor(value);
        if (!ctx || !color) return;
        ctx.group.color = color;
        commit();
    }

    // 묶기 체크: 저장 · 다시 그리기 없이 선택만 기억
    function togglePick(el) {
        const tr = el.closest('tr[data-row]');
        const p = profileOf(el);
        if (!tr || !p) return;
        const set = picks(p.name);
        if (el.checked) set.add(tr.dataset.row);
        else set.delete(tr.dataset.row);
    }

    /* ════════════════ 붙여넣기 불러오기 (병합) ════════════════ */

    // 같은 캐릭: 프로파일 키 또는 처음 불러온 이름(csvName)이 같으면 같은 캐릭으로 봄 (이름 변경 후에도 병합)
    function findProfileKey(name) {
        if (state.profiles[name]) return name;
        return Object.keys(state.profiles).find((k) => state.profiles[k].csvName === name) || null;
    }

    // 병합: 배율 · 레벨 · 직업만 갱신 (내 배율 선택 · 인원 · 도핑 유지)
    function mergeProfile(p, info, bosses) {
        if (info.level != null) p.level = info.level;
        if (info.job) p.job = info.job;
        Object.entries(bosses).forEach(([key, b]) => {
            p.bosses[key] = Object.assign({}, p.bosses[key], { csvRate: b.csvRate });
        });
    }

    const newProfile = (info, bosses) => ({
        level: info.level, name: info.name, job: info.job, csvName: info.name, ocid: null, bosses, rows: {}, groups: {},
    });

    // 성공하면 true
    function importPaste(text) {
        let parsed;
        try {
            parsed = BcPaste.parse(text);
        } catch (e) {
            toast('붙여넣기 실패: ' + e.message);
            return false;
        }
        const { info, bosses } = parsed;
        if (!info.name) {
            const input = prompt('캐릭터 이름을 찾지 못했습니다. 프로파일 이름을 입력하세요.', '');
            if (!input || !input.trim()) return false;
            info.name = input.trim();
        }
        const key = findProfileKey(info.name);
        if (key) {
            mergeProfile(state.profiles[key], info, bosses);
        } else {
            state.profiles[info.name] = newProfile(info, bosses);
        }
        state.activeProfile = key || info.name;
        view = 'profile';
        live.showCache();
        commit();
        toast(`붙여넣기: ${state.activeProfile} ${key ? '배율 갱신' : '새 프로파일'} (보스 ${Object.keys(bosses).length}개)`);
        return true;
    }

    /* ════════════════ 프로파일 관리 ════════════════ */

    // 메뉴 [+ 추가] 목록: 스케줄러 등록 캐릭터 중 프로파일이 아직 없는 캐릭터
    const addables = () => ApiSync.registeredChars().filter((c) => !findProfileKey(c.name));

    function setAdding(on) {
        adding = on;
        render();
    }

    // 빈 프로파일 추가 (배율 없음, 보스 스케줄은 [갱신] 또는 저장된 응답으로 표시)
    function addCharacter(el) {
        const c = addables().find((x) => x.ocid === el.dataset.ocid);
        adding = false;
        if (!c) {
            render();
            return;
        }
        state.profiles[c.name] = Object.assign(newProfile({ level: c.level, name: c.name, job: c.job }, {}), { ocid: c.ocid });
        openProfile(c.name);
        toast(`${c.name} 프로파일을 추가했습니다 (배율은 붙여넣기로 불러오기)`);
    }

    function renameProfile(p) {
        if (!p) return;
        const input = prompt('새 프로파일 이름', p.name);
        if (input == null) return;
        const next = input.trim();
        if (!next || next === p.name) return;
        if (state.profiles[next]) {
            alert(`'${next}' 프로파일이 이미 있습니다.`);
            return;
        }
        // 탭 순서를 유지하며 키 변경
        const old = p.name;
        p.name = next;
        state.profiles = Object.fromEntries(Object.entries(state.profiles).map(([k, v]) => [k === old ? next : k, v]));
        live.rename(old, next);
        if (state.activeProfile === old) state.activeProfile = next;
        commit();
    }

    function deleteProfile(p) {
        if (!p) return;
        if (!confirm(`'${p.name}' 프로파일을 삭제할까요?\nCSV 배율 · 직접입력 배율 · 인원 · 도핑 설정이 모두 지워지며 되돌릴 수 없습니다.`)) return;
        delete state.profiles[p.name];
        live.remove(p.name);
        if (!state.profiles[state.activeProfile]) state.activeProfile = Object.keys(state.profiles)[0] || null;
        if (!state.activeProfile) view = 'summary';
        commit();
    }

    /* ════════════════ 백업 ════════════════ */

    function exportBackup() {
        Util.downloadText(`boss_check_backup_${Util.dateStamp()}.json`, JSON.stringify(state, null, 2), 'application/json');
    }

    async function importBackup(file) {
        let data;
        try {
            data = JSON.parse((await file.text()).replace(/^﻿/, ''));
        } catch (e) {
            alert('JSON 파일을 읽지 못했습니다.');
            return;
        }
        if (!data || typeof data !== 'object' || typeof data.profiles !== 'object') {
            alert('보스 스케줄 백업 파일이 아닙니다.');
            return;
        }
        const count = Object.keys(data.profiles || {}).length;
        if (!confirm(`백업 데이터(프로파일 ${count}개)로 현재 데이터를 덮어씁니다.\n현재 데이터는 사라집니다. 계속할까요?`)) return;
        state = BcStore.normalizeState(data);
        live.clear();
        view = state.activeProfile ? 'profile' : 'summary';
        live.showCache();
        commit();
        toast('백업을 불러왔습니다');
    }

    /* ════════════════ 이벤트 ════════════════ */

    function closeRatePops(except) {
        $view.querySelectorAll('.rate-pop:not([hidden])').forEach((pop) => {
            if (pop === except) return;
            pop.hidden = true;
            const btn = pop.parentNode.querySelector('[data-act="detail"]');
            if (btn) btn.setAttribute('aria-expanded', 'false');
        });
    }

    function toggleRatePop(btn) {
        const pop = btn.parentNode.querySelector('.rate-pop');
        if (!pop) return;
        closeRatePops(pop);
        pop.hidden = !pop.hidden;
        btn.setAttribute('aria-expanded', String(!pop.hidden));
    }

    // 내 배율 난이도 선택: 행의 보스컷 키와 같으면 기본값(null)으로 저장
    function pickMyRate(el) {
        const ctx = rowCtx(el);
        if (!ctx) return;
        const row = live.rows(ctx.p).find((r) => r.rowKey === ctx.rowKey);
        ctx.conf.myKey = row && el.dataset.key === row.csvKey ? null : el.dataset.key;
        commit();
    }

    function importPasteInput() {
        const $in = document.getElementById('pasteInput');
        if ($in && importPaste($in.value)) $in.value = '';
    }

    // 클릭 동작: data-act → (el) => void  (메뉴 · 화면 공용)
    const CLICK = {
        tab: (el) => openProfile(el.dataset.name),
        'add-open': () => setAdding(!adding),
        'add-char': addCharacter,
        view: (el) => showView(el.dataset.view),
        refresh: () => live.loadAll(),
        rename: (el) => renameProfile(profileOf(el)),
        delete: (el) => deleteProfile(profileOf(el)),
        'backup-export': exportBackup,
        'backup-import': () => $backupInput.click(),
        'paste-import': importPasteInput,
        detail: toggleRatePop,
        'my-pick': pickMyRate,
        'order-reset': resetOrder,
        'cleared-toggle': toggleCleared,
        'group-start': (el) => setPicking(el, true),
        'group-cancel': (el) => setPicking(el, false),
        'group-make': makeGroup,
        'group-leave': leaveGroup,
        'group-edit': (el) => setGroupEdit(el, true),
        'group-edit-done': (el) => setGroupEdit(el, false),
        'group-color': (el) => setGroupColor(el, el.dataset.color),
        'group-fold': toggleGroupFold,
    };

    // 행 입력칸 변경: data-act → (conf, el) => void, 끝나면 commit
    const ROW_CHANGE = {
        'add-party': (conf, el) => { conf.addParty = BcStore.positiveDigits(el.value, LIMITS.PARTY_DIGITS); },
        'add-rate': (conf, el) => { conf.addRate = BcStore.positiveDigits(el.value, LIMITS.RATE_DIGITS); },
        'manual-min': (conf, el) => { conf.manualSec = manualSecInput(el.value, conf.manualSec); },
        buff: (conf, el) => { conf.buff[el.dataset.buff] = el.checked; },
        'champ-num': (conf, el) => { conf.buff.champ = BcStore.champDigits(el.value); },
    };

    // 시간 직접입력 칸 값 → 초 ('xx' = 분, 'xx:xx' = 분:초), 형식이 틀리면 이전 값 유지
    function manualSecInput(value, prev) {
        const sec = BcStore.parseManualTime(value);
        return sec === undefined ? prev : sec;
    }

    // 숫자만 입력되는 칸: data-act → 최대 자리수
    const DIGIT_INPUTS = {
        'champ-num': LIMITS.CHAMP_DIGITS,
        'add-party': LIMITS.PARTY_DIGITS,
        'add-rate': LIMITS.RATE_DIGITS,
    };

    // 시간 직접입력 칸 (숫자 + ':' 하나): data-act → 최대 글자 수
    const TIME_INPUTS = {
        'manual-min': LIMITS.MANUAL_TIME_CHARS,
        'group-min': LIMITS.MANUAL_TIME_CHARS,
    };

    function onClick(e) {
        const el = e.target.closest('[data-act]');
        const action = el && CLICK[el.dataset.act];
        if (action) action(el);
    }

    $menu.addEventListener('click', onClick);
    $view.addEventListener('click', onClick);

    $view.addEventListener('change', (e) => {
        const el = e.target;
        const act = el.dataset.act;
        if (act === 'base-minutes') {
            const n = parseFloat(el.value);
            if (n > 0) state.settings.baseMinutes = n;
            commit();
            return;
        }
        if (act === 'group-pick') {
            togglePick(el);
            return;
        }
        if (act === 'group-name') {
            renameGroup(el);
            return;
        }
        if (act === 'group-color-custom') {
            setGroupColor(el, el.value);
            return;
        }
        if (act === 'group-min') {
            const ctx = groupCtx(el);
            if (ctx) ctx.group.manualSec = manualSecInput(el.value, ctx.group.manualSec);
            commit();
            return;
        }
        const update = ROW_CHANGE[act];
        const ctx = update && rowCtx(el);
        if (!ctx) return;
        update(ctx.conf, el);
        commit();
    });

    // 숫자 칸: 입력 중 숫자 외 글자 · 넘치는 자리 제거 / 시간 칸은 ':' 하나까지 허용
    $view.addEventListener('input', (e) => {
        const el = e.target;
        const act = el.dataset.act;
        let text;
        if (DIGIT_INPUTS[act]) {
            text = el.value.replace(/\D/g, '').slice(0, DIGIT_INPUTS[act]);
        } else if (TIME_INPUTS[act]) {
            const [head, ...rest] = el.value.replace(/[^\d:]/g, '').split(':');
            text = (rest.length ? `${head}:${rest.join('')}` : head).slice(0, TIME_INPUTS[act]);
        } else {
            return;
        }
        if (text !== el.value) el.value = text;
    });

    // 시간 칸: 누르면 'xx분xx초' → 'xx:xx'로 바꿔 입력, 값이 안 바뀌고 벗어나면 다시 'xx분xx초' (바뀌면 change → 다시 그림)
    $view.addEventListener('focusin', (e) => {
        const el = e.target;
        if (!TIME_INPUTS[el.dataset.act]) return;
        el.value = el.dataset.edit;
        el.select();
    });

    $view.addEventListener('focusout', (e) => {
        const el = e.target;
        if (!TIME_INPUTS[el.dataset.act]) return;
        el.value = BcStore.formatManualLabel(BcStore.parseManualTime(el.dataset.edit));
    });

    // 엔터 키로 입력 확정
    $view.addEventListener('keydown', (e) => {
        const act = e.target.dataset.act;
        if (e.key === 'Enter' && (act in DIGIT_INPUTS || act in TIME_INPUTS || act === 'base-minutes' || act === 'group-name')) e.target.blur();
    });

    // 바깥 클릭: 내 배율 목록 닫기
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.rate-pop, [data-act="detail"]')) closeRatePops(null);
        if (adding && !e.target.closest('.bc-add')) setAdding(false);
    });

    $backupInput.addEventListener('change', () => {
        if ($backupInput.files[0]) importBackup($backupInput.files[0]);
        $backupInput.value = '';
    });

    /* ════════════════ 시작 ════════════════ */

    // 처음에는 저장된 응답으로 표시, 마지막 갱신으로부터 5분이 지났으면 자동 갱신 (5분 안이면 [갱신] 버튼으로만)
    PageHeader.mount();
    live.showCache();
    render();
    if (ApiSync.shouldAuto()) live.loadAll();
})();
