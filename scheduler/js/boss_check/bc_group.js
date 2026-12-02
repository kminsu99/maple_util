/* ── 보스 체크: 보스 묶음 (같이 가는 보스를 한 덩어리로 표시) ──
 * 보스 스케줄 행 목록 → 표시 항목 목록
 *  - 묶음은 첫 번째 보스 자리에 모아서 표시, 묶음 안 순서는 행 목록(profile.order) 순서
 *  - 월간 보스는 묶지 않음
 * 순수 함수만 (상태 없음)
 * 의존: 없음 (profile 구조는 boss_check/bc_store.js 참고)
 */
(function () {
    'use strict';

    // 행이 속한 묶음 id (없거나 월간이면 null)
    function groupIdOf(profile, row) {
        if (row.monthly) return null;
        const conf = profile.rows[row.rowKey];
        const id = conf && conf.group;
        return id && profile.groups && profile.groups[id] ? id : null;
    }

    // → [{ row } | { gid, group, rows: [...] }]
    function layout(profile, rows) {
        const items = [];
        const byId = new Map();
        rows.forEach((row) => {
            const gid = groupIdOf(profile, row);
            if (!gid) {
                items.push({ row });
                return;
            }
            let item = byId.get(gid);
            if (!item) {
                item = { gid, group: profile.groups[gid], rows: [] };
                byId.set(gid, item);
                items.push(item);
            }
            item.rows.push(row);
        });
        return items;
    }

    // 새 묶음 id: 'g1', 'g2', … 중 비어 있는 가장 작은 번호
    function newId(profile) {
        for (let i = 1; ; i++) if (!profile.groups[`g${i}`]) return `g${i}`;
    }

    // 기본 이름: '묶음 n' 중 안 쓰는 가장 작은 번호
    function newName(profile) {
        const names = new Set(Object.values(profile.groups).map((g) => g.name));
        for (let i = 1; ; i++) if (!names.has(`묶음 ${i}`)) return `묶음 ${i}`;
    }

    window.BcGroup = Object.freeze({ groupIdOf, layout, newId, newName });
})();
