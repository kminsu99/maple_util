/* ── 보스 체크: 화면 HTML (데이터 → HTML 문자열, 계산 · 저장 · 이벤트 없음) ──
 * 화면: 메뉴 · 전체 요약 · 프로파일 · 붙여넣기 · 백업 · 설정
 * 보스 스케줄 표: 행을 끌어서 순서 변경 (월간 제외, boss_check.js) / 묶기 | (끌기 아이콘) | (클리어) | 난이도 | 보스 | 내 배율 + 인원 × 배율 = 예상시간 | 직접입력(분 또는 분:초) | 도핑(뿌리기 | 콜렉터 | 세이람 | 유챔)
 *  - 표 맨 위 도핑 소모량 4줄 (월간 · 주간 · 이번주 사용량 · 예약 사용량): 도핑 칸에 맞춰 개수, 유챔은 코인
 *  - 표시 항목(보스 한 줄 또는 묶음)마다 tbody 하나: 끌기 단위, 묶음은 머리 줄 + 보스 줄
 * 의존: util.js, difficulty.js, api_sync.js, boss_check/bc_data.js, bc_boss_key.js, bc_store.js, bc_group.js, bc_estimate.js
 *
 * ctx = { state, view, live, picks, picking, adding, addables }
 *  - adding: 캐릭터 추가 목록을 펼쳤으면 true, addables(): 추가할 수 있는 스케줄러 등록 캐릭터 [{ ocid, name, world, level }]
 *  - live: BcLive.create 결과, picks(프로파일 이름) → 묶기 선택한 행 키 Set
 *  - picking(프로파일 이름) → 묶기 중이면 true (아니면 묶기 칸 숨김)
 *  - clearedOpen(프로파일 이름) → 클리어한 보스 목록을 펼쳤으면 true (기본 접힘)
 *  - editingGroup(프로파일 이름, 묶음 id) → 묶음 편집 중이면 true (이름 · 색 변경)
 */
(function () {
    'use strict';

    const esc = Util.esc;
    const { LIMITS, BUFFS, BUFF_DIR } = BcData;
    const E = BcEstimate;
    const badge = (difficulty) => Difficulty.badge(difficulty);
    const join = (list, fn) => list.map(fn).join('');

    /* ── 메뉴: [전체 요약] [프로파일 탭들] [(+)] ······ [붙여넣기] [백업] [설정] [갱신(아래 마지막 갱신 시각)] ── */

    function menuHtml(ctx) {
        const { state, view, live } = ctx;
        const btn = (active, attrs, text, extra) =>
            `<button type="button" class="top-btn${extra || ''}${active ? ' is-active' : ''}" ${attrs}>${text}</button>`;
        const viewBtn = (name, text, extra) => btn(view === name, `data-act="view" data-view="${name}"`, text, extra);
        const tabs = join(Object.keys(state.profiles), (name) =>
            btn(view === 'profile' && name === state.activeProfile, `data-act="tab" data-name="${esc(name)}"`,
                esc(name) + tabGaugeHtml(ctx, state.profiles[name]), ' has-gauge'));
        return viewBtn('summary', '전체 요약')
            + `<div class="bc-tabs">${tabs}</div>`
            + addCharHtml(ctx)
            + '<span class="menu-sep"></span>'
            + viewBtn('paste', '붙여넣기', ' is-primary')
            + viewBtn('backup', '백업')
            + viewBtn('settings', '설정')
            // [갱신]: 모든 프로파일 보스 스케줄 다시 조회 (조회 중에는 비활성)
            //  아래에 마지막 갱신 시각 (스케줄러 · 보스 스케줄 공용, ApiSync.lastAt)
            + '<div class="refresh-box">'
            + btn(false, `data-act="refresh"${live.isLoading() ? ' disabled' : ''}`, live.isLoading() ? '갱신 중…' : '갱신')
            + `<small class="refresh-at">${ApiSync.lastAt() ? Util.fmtDateTime(ApiSync.lastAt()) : '갱신 기록 없음'}</small>`
            + '</div>';
    }

    // [(+)] 캐릭터 추가 (base/img/circle-plus.svg 아이콘만): 스케줄러 등록 캐릭터 중 프로파일이 없는 캐릭터 목록 → 누르면 빈 프로파일 추가
    function addCharHtml(ctx) {
        const btn = `<button type="button" class="add-btn" data-act="add-open" aria-expanded="${ctx.adding}" aria-label="캐릭터 추가" title="캐릭터 추가"><span class="icon icon-plus" aria-hidden="true"></span></button>`;
        if (!ctx.adding) return `<div class="bc-add">${btn}</div>`;
        const list = ctx.addables();
        const body = list.length
            ? `<ul>${join(list, (c) => `
                <li><button type="button" data-act="add-char" data-ocid="${esc(c.ocid)}">
                    <span class="add-name">${esc(c.name)}</span>
                    <span class="muted">${c.level ? `Lv.${c.level} · ` : ''}${esc(c.world)}</span>
                </button></li>`)}</ul>`
            : '<p class="muted">추가할 캐릭터가 없습니다. 스케줄러에서 캐릭터를 등록하고 갱신하면 여기에 나옵니다.</p>';
        return `<div class="bc-add">${btn}<div class="add-pop"><div class="add-pop-head">스케줄러 등록 캐릭터</div>${body}</div></div>`;
    }

    // 프로파일 탭 이름 아래 주간보스 게이지 (클리어 / 주간 보스, 주간 보스가 없으면 빈 자리만)
    function tabGaugeHtml(ctx, p) {
        const w = E.stats(p, ctx.live.rows(p), ctx.state.settings.baseMinutes).weekly;
        const pct = w.count ? Math.round((w.cleared / w.count) * 100) : 0;
        const done = w.count > 0 && w.cleared >= w.count;
        return `<span class="tab-gauge${done ? ' is-complete' : ''}${w.count ? '' : ' is-empty'}" role="progressbar"
            aria-label="주간보스 ${w.cleared}/${w.count}" aria-valuemin="0" aria-valuemax="${w.count}" aria-valuenow="${w.cleared}"
            title="주간보스 ${w.cleared}/${w.count}"><i style="width:${pct}%"></i></span>`;
    }

    /* ── 프로파일 머리 (캐릭 정보 + 이름 변경 · 삭제) ── */

    function profileHeadHtml(p) {
        return `
            <div class="ph">
                <div class="ph-info">
                    ${p.level != null ? `<span class="ph-level">Lv.${p.level}</span>` : ''}
                    <span class="ph-name">${esc(p.name)}</span>
                    <span class="ph-job">${esc(p.job)}</span>
                </div>
                <div class="ph-actions">
                    <button type="button" class="btn btn-sm" data-act="rename">이름 변경</button>
                    <button type="button" class="btn btn-sm is-danger" data-act="delete">삭제</button>
                </div>
            </div>`;
    }

    /* ── 보스 스케줄 표 ── */

    // 내 배율 목록: 고르면 그 난이도의 배율 사용 (저장)
    function myRatePopHtml(p, row, myKey) {
        const diffs = BcBossKey.bossDiffs(p.bosses, row.csvKey ? BcBossKey.splitKey(row.csvKey).name : row.name);
        const list = diffs.length
            ? `<ul>${join(diffs, (d) => `
                <li class="${d.key === myKey ? 'is-current' : ''}">
                    <button type="button" data-act="my-pick" data-key="${esc(d.key)}">
                        ${badge(d.difficulty)}
                        <span class="pop-rate">${E.fmtRate2(d.rate)}%</span>
                    </button>
                </li>`)}</ul>`
            : '<p class="muted">CSV에서 이 보스를 찾지 못했습니다</p>';
        const unmatched = row.csvKey ? '' : `<p class="muted">CSV와 연결되지 않음 · API 값: ${esc(row.name)} / ${esc(row.difficulty)}</p>`;
        return `
            <div class="rate-pop" hidden>
                <div class="rate-pop-head">${esc(row.name)} 내 배율 선택</div>
                ${list}
                ${unmatched}
            </div>`;
    }

    const digitInput = (cls, act, digits, value, label) =>
        `<input class="${cls}" type="text" inputmode="numeric" maxlength="${digits}" data-act="${act}" value="${value || ''}" aria-label="${label}">`;

    // 시간 직접입력 칸: 'xx' = 분, 'xx:xx' · 'xxx' · 'xxxx' = 분:초 (seconds = 저장된 초)
    //  평소엔 'xx분xx초'로 보이고, 누르면 data-edit 값('xx:xx')으로 바뀌어 입력 (boss_check.js focusin · focusout)
    const timeInput = (act, seconds, label) =>
        `<input class="add-input is-min${seconds ? ' has-value' : ''}" type="text" inputmode="numeric" maxlength="${LIMITS.MANUAL_TIME_CHARS}"
            data-act="${act}" data-edit="${BcStore.formatManualTime(seconds)}" value="${BcStore.formatManualLabel(seconds)}" aria-label="${label}">`;

    function buffCellsHtml(conf) {
        return join(BUFFS, (f) => (f.kind === 'champ'
            // 유챔: 숫자 직접입력 칸 (0이면 빈칸)
            ? `<td class="col-buff"><input class="champ-input" type="text" inputmode="numeric" maxlength="${LIMITS.CHAMP_DIGITS}" data-act="champ-num"
                value="${conf.buff.champ || ''}" placeholder="0" aria-label="유챔 (숫자 ${LIMITS.CHAMP_DIGITS}자리까지)"></td>`
            : `<td class="col-buff"><input class="buff-check" type="checkbox" data-act="buff" data-buff="${f.id}"
                ${conf.buff[f.id] ? 'checked' : ''} aria-label="${esc(f.label)}"></td>`));
    }

    const fmtCoin = (n) => n.toLocaleString('ko-KR');

    // 도핑 소모량 칸 (도핑 열마다): 개수, 유챔은 코인 소모량 (title에 유챔 쓴 보스 수)
    function buffUseCellsHtml(use, tag, what) {
        return join(BUFFS, (f) => (f.kind === 'champ'
            ? `<${tag} class="col-buff buff-count is-coin" title="${what} 유챔 ${use.champ}개 · 코인 ${fmtCoin(use.coin)}">${fmtCoin(use.coin)}</${tag}>`
            : `<${tag} class="col-buff buff-count" title="${what} ${esc(f.label)} ${use[f.id]}개">${use[f.id]}</${tag}>`));
    }

    // 묶음 머리 줄: 묶음 보스 중 도핑을 체크한 보스 수, 유챔은 코인 소모량
    function groupBuffCellsHtml(p, item) {
        return buffUseCellsHtml(E.buffUse(p, item.rows), 'td', '묶음 보스');
    }

    // 표 맨 위 4줄: [제목(4줄 높이)] | 예상시간 열: 총 예상시간 · 남은 시간 | 직접입력 열: 소모량 라벨 | 도핑 열: 소모량
    //  timeCells: 예상시간 열 4칸 HTML (줄 순서)
    function usageRowsHtml(p, rows, titleCell, timeCells) {
        return join(E.buffUsage(p, rows), (u, i) => `
            <tr class="group-row usage-row">
                ${i === 0 ? titleCell : ''}
                <td class="col-time usage-time">${timeCells[i]}</td>
                <th class="usage-label" title="${esc(u.title)}">${esc(u.label)}</th>
                ${buffUseCellsHtml(u.use, 'td', esc(u.label))}
            </tr>`);
    }

    function buffHeadHtml() {
        return join(BUFFS, (f) => `
            <th class="col-buff">
                <span class="buff-head">
                    <img src="${BUFF_DIR}${esc(f.img)}" alt="" onerror="this.remove()">
                    <span>${esc(f.label)}</span>
                </span>
            </th>`);
    }

    // 묶기 선택칸: 월간은 빈칸, 묶음 안 보스는 [×](묶음에서 빼기), 나머지는 체크박스
    function pickCellHtml(row, opt) {
        if (row.monthly) return '<td class="col-pick"></td>';
        if (opt.member) {
            return '<td class="col-pick"><button type="button" class="pick-leave" data-act="group-leave" title="묶음에서 빼기" aria-label="묶음에서 빼기">×</button></td>';
        }
        return `<td class="col-pick"><input class="pick-check" type="checkbox" data-act="group-pick" ${opt.picked ? 'checked' : ''}
            title="묶을 보스 선택" aria-label="묶을 보스 선택"></td>`;
    }

    // opt = { member: 묶음 안 보스, picked: 묶기 선택됨 }
    function rowHtml(p, row, baseMinutes, opt) {
        const conf = E.rowConfOf(p, row);
        const myKey = E.myKeyOf(p, row, conf);
        const picked = myKey && myKey !== row.csvKey;
        const est = E.rowEstimate(p, row, conf, baseMinutes);
        const time = est.seconds == null
            ? '<span class="time-impossible">불가</span>'
            : `<span class="time-main">${E.formatTime(est.seconds)}</span>`;
        return `
            <tr data-row="${esc(row.rowKey)}" data-idx="${row.idx}" class="${row.done ? 'is-cleared' : ''}${opt.member ? ' is-member' : ''}"${opt.hidden ? ' hidden' : ''}
                ${row.monthly ? '' : `title="끌어서 순서 변경${opt.member ? ' (묶음 안)' : ''}"`}>
                ${pickCellHtml(row, opt)}
                <td class="col-drag">${row.monthly ? '' : '<span class="icon icon-drag drag-icon" aria-hidden="true"></span>'}</td>
                <td class="col-clear">
                    <input class="clear-check" type="checkbox" ${row.done ? 'checked' : ''} disabled tabindex="-1"
                        aria-label="클리어 (API)" title="${row.done ? '클리어' : '미클리어'} (인게임 스케줄러 기준)">
                </td>
                <td class="col-dif">${badge(row.difficulty)}</td>
                <td class="col-boss">
                    <span class="boss-name">${esc(row.name)}</span>${row.monthly ? '<span class="tag-monthly" title="매월 1일 초기화">월간</span>' : ''}
                </td>
                <td class="col-my">
                    <button type="button" class="my-btn${picked ? ' is-picked' : ''}" data-act="detail" aria-expanded="false"
                        title="누르면 난이도별 csv 배율에서 선택">
                        <span class="my-rate"><span class="my-num">${E.fmtRate2(E.csvRateOf(p, myKey))}</span>%</span><span class="caret">▼</span>
                    </button>
                    ${myRatePopHtml(p, row, myKey)}
                </td>
                <td class="col-op" aria-hidden="true">+</td>
                <td class="col-add">
                    <span class="add-box">
                        ${digitInput('add-input is-party', 'add-party', LIMITS.PARTY_DIGITS, conf.addParty, '인원')}
                        <span class="col-op" aria-hidden="true">×</span>
                        ${digitInput('add-input is-rate', 'add-rate', LIMITS.RATE_DIGITS, conf.addRate, '배율')}
                        <span class="unit">%</span>
                    </span>
                </td>
                <td class="col-op" aria-hidden="true">=</td>
                <td class="col-time${conf.manualSec ? ' is-ignored' : ''}"${conf.manualSec ? ' title="직접입력 시간을 합계에 사용"' : ''}>${time}<span class="time-sub">적용 ${est.adj == null ? '-' : E.fmtRate(est.adj) + '%'}</span></td>
                <td class="col-manual">
                    ${timeInput('manual-min', conf.manualSec, '시간 직접입력 (분, 분:초 또는 분초 4자리)')}
                </td>
                ${buffCellsHtml(conf)}
            </tr>`;
    }

    // 묶음 편집 중: 이름 입력칸 / 색 고르기 + [완료]
    function groupNameHtml(item, editing) {
        if (!editing) return `<span class="group-name">${esc(item.group.name || '묶음')}</span>`;
        return `<input class="group-name-input" type="text" maxlength="20" data-act="group-name" value="${esc(item.group.name)}" aria-label="묶음 이름">`;
    }

    function groupToolsHtml(item, editing) {
        if (!editing) return '<button type="button" class="btn btn-sm" data-act="group-edit" title="묶음 이름 · 색 변경">편집</button>';
        const swatches = join(BcData.GROUP_COLORS, (c) =>
            `<button type="button" class="group-swatch${c === item.group.color ? ' is-current' : ''}" data-act="group-color" data-color="${c}"
                style="background:${c}" title="${c}" aria-label="색 ${c}"></button>`);
        return `
            <span class="group-edit">
                ${swatches}
                <input class="group-color-input" type="color" data-act="group-color-custom" value="${item.group.color}" title="직접 고르기" aria-label="색 직접 고르기">
                <button type="button" class="btn btn-sm is-primary" data-act="group-edit-done">완료</button>
            </span>`;
    }

    // 묶음 머리 줄: (끌기) | 클리어(모두 클리어면 체크) | 접기 · 이름 · n/m | [편집](내 배율 칸, 편집 중엔 색 고르기가 인원 × 배율 칸까지) | 묶음 예상시간(보스 합) | 묶음시간(분) | 도핑별 체크한 보스 수
    function groupHeadHtml(p, item, baseMinutes, editing) {
        const t = E.groupTime(p, item, baseMinutes);
        const n = item.rows.length;
        const byGroup = t.groupSeconds > t.sum;
        return `
            <tr class="group-head${t.allDone ? ' is-cleared' : ''}" title="끌어서 묶음 순서 변경">
                <td class="col-pick"></td>
                <td class="col-drag"><span class="icon icon-drag drag-icon" aria-hidden="true"></span></td>
                <td class="col-clear">
                    <input class="clear-check" type="checkbox" ${t.allDone ? 'checked' : ''} disabled tabindex="-1"
                        aria-label="묶음 클리어 (API)" title="묶음 보스 모두 클리어하면 체크 (인게임 스케줄러 기준)">
                </td>
                <td colspan="2" class="col-boss">
                    <button type="button" class="group-fold" data-act="group-fold" aria-expanded="${!item.group.folded}"
                        title="묶음 보스 ${item.group.folded ? '펼치기' : '접기'}">${item.group.folded ? '▶' : '▼'}</button>
                    ${groupNameHtml(item, editing)}
                    <span class="counter" title="클리어 / 묶음 보스">${t.cleared}/${n}</span>
                </td>
                ${editing
                    ? `<td colspan="4" class="col-my group-tools">${groupToolsHtml(item, editing)}</td>`
                    : `<td class="col-my group-tools">${groupToolsHtml(item, editing)}</td><td colspan="3"></td>`}
                <td class="col-time${byGroup ? ' is-by-group' : ''}" title="묶음시간과 보스 합 중 긴 쪽을 합계에 사용">
                    <span class="time-main">${E.formatTime(t.total)}</span><span class="time-sub">보스 합 ${E.formatTime(t.sum)}</span>
                </td>
                <td class="col-manual">
                    ${timeInput('group-min', item.group.manualSec, '묶음시간 (분, 분:초 또는 분초 4자리)')}
                </td>
                ${groupBuffCellsHtml(p, item)}
            </tr>`;
    }

    // 표시 항목 하나 = tbody 하나 (끌기 단위) / 월간은 고정 / hidden: 접힌 클리어 항목
    function itemHtml(ctx, p, item, baseMinutes, hidden) {
        const picks = ctx.picks(p.name);
        const hide = hidden ? ' hidden' : '';
        if (!item.gid) {
            const row = item.row;
            return `<tbody class="${row.monthly ? '' : 'is-sortable'}"${hide}>${rowHtml(p, row, baseMinutes, { picked: picks.has(row.rowKey) })}</tbody>`;
        }
        return `
            <tbody class="is-sortable is-group" data-group="${esc(item.gid)}" style="--gc:${item.group.color}"${hide}>
                ${groupHeadHtml(p, item, baseMinutes, ctx.editingGroup(p.name, item.gid))}
                ${join(item.rows, (row) => rowHtml(p, row, baseMinutes, { member: true, hidden: item.group.folded }))}
            </tbody>`;
    }

    // 클리어 항목: 보스 한 줄은 클리어, 묶음은 모두 클리어일 때만 (일부만 클리어면 미클리어 쪽에 남김)
    const itemDone = (item) => (item.gid ? item.rows.every((r) => r.done) : item.row.done);

    // 미클리어 항목 → 구분 줄 [클리어 n ▶ 펼치기] → 클리어 항목 (기본 접힘, 접혀도 끌기 순서 저장용으로 그려 둠)
    function bodyHtml(ctx, p, rows, baseMinutes) {
        const items = BcGroup.layout(p, rows);
        const pending = items.filter((it) => !itemDone(it));
        const cleared = items.filter(itemDone);
        const html = join(pending, (it) => itemHtml(ctx, p, it, baseMinutes, false));
        if (!cleared.length) return html;
        const open = ctx.clearedOpen(p.name);
        const count = cleared.reduce((n, it) => n + (it.gid ? it.rows.length : 1), 0);
        return html + `
            <tbody class="cleared-divider">
                <tr>
                    <td colspan="${11 + BUFFS.length}">
                        <button type="button" class="cleared-toggle" data-act="cleared-toggle" aria-expanded="${open}">
                            <span class="caret">${open ? '▼' : '▶'}</span> 클리어한 보스 ${count}개 ${open ? '접기' : '펼치기'}
                        </button>
                    </td>
                </tr>
            </tbody>`
            + join(cleared, (it) => itemHtml(ctx, p, it, baseMinutes, !open));
    }

    // API 상태별 안내 문구 (표 대신 표시), 표를 그릴 수 있으면 ''
    function liveMessage(info) {
        if (!info || info.status === 'idle') return '위쪽 [갱신]을 누르면 API에서 보스 스케줄을 불러옵니다.';
        if (info.status === 'loading') return 'API에서 보스 스케줄을 불러오는 중…';
        if (info.status === 'nokey') return '오른쪽 위 [API 키 등록]에서 넥슨 오픈API 키를 등록하세요.';
        if (info.status === 'error') return `불러오기 실패: ${esc(info.msg || '')}`;
        return '';
    }

    function staleHtml(info) {
        if (!info || info.stale === undefined) return '';
        return `<p class="stale-note">API를 불러오지 못해 저장된 응답(${Util.fmtDateTime(info.at)})을 표시합니다${info.stale ? ` · ${esc(info.stale)}` : ''}</p>`;
    }

    // 보스 스케줄 (제목 + 표): 프로파일 화면 · 전체 요약 공용
    //  표가 있으면 제목 · 합계를 표 맨 윗줄에 (합계 오른쪽 끝 = 예상시간 칸 오른쪽 끝)
    function scheduleHtml(ctx, p) {
        const baseMinutes = ctx.state.settings.baseMinutes;
        const info = ctx.live.info(p.name);
        const rows = ctx.live.rows(p);
        const s = E.stats(p, rows, baseMinutes);
        const msg = liveMessage(info);
        //  below: 제목 줄 아래 (표가 있을 때 순서초기화 버튼)
        const title = (extra, below) => `
            <div class="card-head sub-head">
                <div class="sched-head-left">
                    <div class="sched-head-line">
                        <h2>보스 스케줄</h2>
                        ${msg ? '' : `
                            <span class="counter" title="클리어 / 월간 보스">월간 ${s.monthly.cleared}/${s.monthly.count}</span>
                            <span class="counter" title="클리어 / 주간 보스">주간 ${s.weekly.cleared}/${s.weekly.count}</span>`}
                    </div>
                    ${below || ''}
                </div>
                ${extra || ''}
            </div>`;

        if (msg || !rows.length) {
            return `
                <div class="sched">
                    ${title()}
                    ${staleHtml(info)}
                    <div class="empty">${msg || '인게임 스케줄러에 등록된 주간 · 월간 보스가 없습니다.'}</div>
                </div>`;
        }
        const picking = ctx.picking(p.name);
        // 묶기: 누르면 묶기 칸(체크박스 · 묶음에서 빼기)이 나타나고 [묶기 완료] · [취소]
        const groupBtns = picking
            ? `<button type="button" class="btn btn-sm is-primary" data-act="group-make" title="왼쪽 칸에서 고른 보스를 묶음으로 (묶음 보스를 같이 고르면 그 묶음에 추가)">묶기 완료</button>
                <button type="button" class="btn btn-sm" data-act="group-cancel">취소</button>`
            : '<button type="button" class="btn btn-sm" data-act="group-start" title="묶을 보스를 고르는 칸 표시">묶기</button>';
        const resetBtn = `
            <span class="sched-tools">
                <button type="button" class="btn btn-sm" data-act="order-reset" title="보스 순서를 기본 순서(배율 낮은 순)로 되돌림">순서초기화</button>
                ${groupBtns}
            </span>`;
        // 총 예상시간 · 남은 시간: 예상시간 열에 맞춰 라벨 / 값 4칸
        const timeCells = [
            '<span class="usage-time-label">총 예상시간</span>',
            `<strong class="time-main">${E.formatTime(s.total)}</strong>`,
            '<span class="usage-time-label" title="미클리어 보스 합계">남은 시간</span>',
            `<strong class="time-main">${E.formatTime(s.remain)}</strong>`,
        ];
        // 제목 칸: 예상시간 열 앞까지 (묶기 칸은 묶기 중에만 보이므로 그때만 한 칸 더)
        const titleSpan = picking ? 9 : 8;
        return `
            <div class="sched">
                ${staleHtml(info)}
                <div class="table-scroll">
                    <table class="boss-table${picking ? ' is-picking' : ''}">
                        <thead>
                            ${usageRowsHtml(p, rows, `<th colspan="${titleSpan}" rowspan="4" class="sched-title">${title('', resetBtn)}</th>`, timeCells)}
                            <tr>
                                <th class="col-pick" title="묶을 보스 선택">묶기</th><th class="col-drag"></th><th class="col-clear">클리어</th><th>난이도</th><th class="col-boss">보스</th><th class="col-my">내 배율</th><th class="col-op"></th><th class="col-add">인원 × 배율</th><th class="col-op"></th><th>예상시간</th><th class="col-manual" title="입력하면 총 예상시간 · 남은 시간에 예상시간 대신 사용 (12 = 12분, 130 = 1분 30초, 12:30 · 1230 = 12분 30초)">직접입력</th>
                                ${buffHeadHtml()}
                            </tr>
                        </thead>
                        ${bodyHtml(ctx, p, rows, baseMinutes)}
                    </table>
                </div>
                ${s.impossible ? `<p class="muted" style="margin-top:8px">※ '불가' 보스 ${s.impossible}개는 합계에서 제외</p>` : ''}
            </div>`;
    }

    // 프로파일 박스 (캐릭 정보 · 버튼 · 보스 스케줄)
    function profileBoxHtml(ctx, p) {
        return `
            <section class="bc-card" data-profile="${esc(p.name)}">
                ${profileHeadHtml(p)}
                ${scheduleHtml(ctx, p)}
            </section>`;
    }

    /* ── 화면 ── */

    function summaryHtml(ctx) {
        const profiles = Object.values(ctx.state.profiles);
        if (!profiles.length) {
            return `
                <section class="bc-card">
                    <div class="empty">
                        프로파일이 없습니다.<br>
                        [붙여넣기]에서 환산 효율·보스컷 [전체 보기] 페이지를 전체 복사해 붙여넣으세요.
                    </div>
                </section>`;
        }
        const cards = join(profiles, (p) => {
            const s = E.stats(p, ctx.live.rows(p), ctx.state.settings.baseMinutes);
            const pct = s.count ? Math.round((s.cleared / s.count) * 100) : 0;
            return `
                <button type="button" class="summary-card" data-act="tab" data-name="${esc(p.name)}">
                    <div class="sc-head">
                        ${p.level != null ? `<span class="sc-level">Lv.${p.level}</span>` : ''}
                        <span class="sc-name">${esc(p.name)}</span>
                        <span class="sc-job">${esc(p.job)}</span>
                    </div>
                    <div class="sc-row"><span>월간</span><strong>${s.monthly.cleared}/${s.monthly.count}</strong></div>
                    <div class="sc-row"><span>주간</span><strong>${s.weekly.cleared}/${s.weekly.count}</strong></div>
                    <div class="sc-row"><span>남은 예상시간</span><strong>${s.count ? E.formatTime(s.remain) : '-'}</strong></div>
                    <div class="progress"><span style="width:${pct}%"></span></div>
                </button>`;
        });
        return `
            <section class="bc-card">
                <div class="card-head">
                    <h2>전체 요약</h2><span class="muted">카드를 누르면 해당 프로파일로 이동</span>
                </div>
                <div class="summary-grid">${cards}</div>
            </section>
            ${join(profiles, (p) => profileBoxHtml(ctx, p))}`;
    }

    function profileHtml(ctx) {
        return profileBoxHtml(ctx, ctx.state.profiles[ctx.state.activeProfile]);
    }

    function pasteHtml() {
        return `
            <section class="bc-card">
                <div class="card-head"><h2>붙여넣기</h2></div>
                <p class="set-desc">
                    환산 효율·보스컷 페이지에서 [전체 보기]를 누른 뒤 Ctrl+A → Ctrl+C로 전체 복사해 아래에 붙여넣고 [불러오기]를 누르세요.<br>
                    보스 수로 순서표(${BcPaste.counts})를 골라 배율을 읽고, 데스티니 · 유챔 항목은 건너뜁니다. 같은 캐릭터면 배율만 갱신합니다.
                </p>
                <textarea class="paste-input" id="pasteInput" placeholder="여기에 붙여넣기 (Ctrl+V)"></textarea>
                <div class="set-row">
                    <button type="button" class="btn is-primary" data-act="paste-import">불러오기</button>
                </div>
            </section>`;
    }

    function backupHtml() {
        return `
            <section class="bc-card">
                <div class="card-head"><h2>백업</h2></div>
                <div class="set-row">
                    <button type="button" class="btn is-primary" data-act="backup-export">JSON 내보내기</button>
                    <span class="set-desc">모든 프로파일 · CSV 배율 · 직접입력 배율 · 인원 · 도핑 · 설정을 JSON 파일로 내려받습니다.</span>
                </div>
                <div class="set-row">
                    <button type="button" class="btn" data-act="backup-import">JSON 가져오기</button>
                    <span class="set-desc">백업 JSON 파일로 현재 데이터를 덮어씁니다. 덮어쓰기 전에 확인 창이 뜹니다.</span>
                </div>
            </section>`;
    }

    function settingsHtml(ctx) {
        return `
            <section class="bc-card">
                <div class="card-head"><h2>설정</h2></div>
                <div class="set-row">
                    <label>기준 시간 <input class="set-input" type="number" min="1" step="1" data-act="base-minutes" value="${ctx.state.settings.baseMinutes}"> 분</label>
                    <span class="set-desc">배율 100%일 때 걸리는 시간입니다. 예상시간 = 기준 시간 ÷ (적용 배율 ÷ 100)</span>
                </div>
                <div class="set-row">
                    <span class="set-desc">
                        보스 스케줄 · 클리어: 오른쪽 위 넥슨 오픈API 키(스케줄러 페이지와 공용)로 프로파일 이름과 같은 캐릭터를 찾아,
                        인게임 스케줄러에 등록된 월간 · 주간 보스와 클리어 여부를 가져옵니다. 페이지를 열 때마다 새로 가져옵니다.
                    </span>
                </div>
            </section>`;
    }

    // 화면 이름 → HTML (profile은 활성 프로파일이 있을 때만)
    const VIEWS = {
        summary: summaryHtml,
        profile: profileHtml,
        paste: pasteHtml,
        backup: backupHtml,
        settings: settingsHtml,
    };

    window.BcView = Object.freeze({ VIEWS, menuHtml });
})();
