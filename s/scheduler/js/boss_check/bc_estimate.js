/* ── 보스 체크: 배율 → 예상시간 계산 · 표기 ──
 * 적용 배율 = 내 배율 + 인원 × 배율 (빈칸은 0)
 * 예상시간 = 기준 시간 ÷ (적용 배율 ÷ 100)  (환산시간.user.js 계산식), MIN_RATE 미만이면 불가
 * 합계(총 예상시간 · 남은 시간)는 시간 직접입력(분)이 있는 행이면 예상시간 대신 그 값
 * 묶음: 묶음시간(분)과 보스 합 중 긴 쪽을 합계에 사용
 *  - 예상시간 = max(묶음시간, 보스 합)
 *  - 남은 시간 = 모두 클리어면 0, 아니면 max(묶음시간 - 클리어한 보스 합, 미클리어 보스 합)
 * 순수 함수만 (상태 없음)
 * 의존: boss_check/bc_data.js, boss_check/bc_store.js, boss_check/bc_group.js
 */
(function () {
    'use strict';

    const { LIMITS } = BcData;

    // 모두 비면 null
    function adjustedRate(myRate, party, rate) {
        const add = (party || 0) * (rate || 0);
        if (myRate == null && !add) return null;
        return (myRate || 0) + add;
    }

    function estimateSeconds(rate, baseMinutes) {
        return (baseMinutes * 60) / (rate / 100);
    }

    function csvRateOf(profile, key) {
        const b = key && profile.bosses[key];
        return b ? b.csvRate : null;
    }

    // 행 설정 (저장된 값이 없으면 기본값)
    function rowConfOf(profile, row) {
        return profile.rows[row.rowKey] || BcStore.normalizeRow(null);
    }

    // 내 배율 키 = 고른 난이도 ?? 행의 보스컷 키
    function myKeyOf(profile, row, conf) {
        return conf.myKey && profile.bosses[conf.myKey] ? conf.myKey : row.csvKey;
    }

    // → { adj: 적용 배율, seconds: 예상 초 (불가면 null) }
    function rowEstimate(profile, row, conf, baseMinutes) {
        const adj = adjustedRate(csvRateOf(profile, myKeyOf(profile, row, conf)), conf.addParty, conf.addRate);
        if (adj == null || adj < LIMITS.MIN_RATE) return { adj, seconds: null };
        return { adj, seconds: estimateSeconds(adj, baseMinutes) };
    }

    // 합계에 쓰는 행 시간(초): 시간 직접입력이 있으면 그 값, 없으면 예상시간 (불가면 null)
    function rowSeconds(profile, row, conf, baseMinutes) {
        if (conf.manualSec) return conf.manualSec;
        return rowEstimate(profile, row, conf, baseMinutes).seconds;
    }

    // 행 하나의 합계 몫 → { total, remain, impossible } (초)
    function rowTime(profile, row, baseMinutes) {
        const seconds = rowSeconds(profile, row, rowConfOf(profile, row), baseMinutes);
        return {
            total: seconds || 0,
            remain: seconds != null && !row.done ? seconds : 0,
            impossible: seconds == null ? 1 : 0,
        };
    }

    // 묶음의 합계 몫 → { total, remain, impossible, sum(보스 합), groupSeconds(묶음시간, 없으면 0), cleared, allDone }
    function groupTime(profile, item, baseMinutes) {
        const groupSeconds = item.group.manualSec || 0;
        const t = item.rows.reduce((acc, row) => {
            const r = rowTime(profile, row, baseMinutes);
            return {
                sum: acc.sum + r.total,
                undone: acc.undone + r.remain,
                impossible: acc.impossible + r.impossible,
                cleared: acc.cleared + (row.done ? 1 : 0),
            };
        }, { sum: 0, undone: 0, impossible: 0, cleared: 0 });
        const allDone = t.cleared === item.rows.length;
        return {
            total: Math.max(groupSeconds, t.sum),
            remain: allDone ? 0 : Math.max(groupSeconds - (t.sum - t.undone), t.undone),
            impossible: t.impossible,
            sum: t.sum,
            groupSeconds,
            cleared: t.cleared,
            allDone,
        };
    }

    // 클리어 / 보스 수: { cleared, count }
    const clearCount = (rows) => ({ cleared: rows.filter((r) => r.done).length, count: rows.length });

    // 보스 스케줄 행 목록 → { cleared, count, monthly, weekly, total, remain, impossible } (초 단위, 불가 보스는 합계 제외)
    //  monthly · weekly: 월간 · 주간 보스만 센 { cleared, count }
    function stats(profile, rows, baseMinutes) {
        const split = {
            monthly: clearCount(rows.filter((r) => r.monthly)),
            weekly: clearCount(rows.filter((r) => !r.monthly)),
        };
        const sum = BcGroup.layout(profile, rows).reduce((s, item) => {
            const t = item.gid ? groupTime(profile, item, baseMinutes) : rowTime(profile, item.row, baseMinutes);
            return {
                cleared: s.cleared,
                count: s.count,
                total: s.total + t.total,
                remain: s.remain + t.remain,
                impossible: s.impossible + t.impossible,
            };
        }, Object.assign(clearCount(rows), { total: 0, remain: 0, impossible: 0 }));
        return Object.assign(sum, split);
    }

    // 환산시간.user.js와 같은 표기: "1시간 40분" / "55분 33초"
    function formatTime(totalSeconds) {
        const s = Math.round(totalSeconds);
        const h = Math.floor(s / 3600);
        const m = Math.floor((s % 3600) / 60);
        const sec = s % 60;
        if (h > 0) return `${h}시간 ${m}분`;
        return `${m}분 ${String(sec).padStart(2, '0')}초`;
    }

    // 소수 둘째 자리까지, 끝의 0은 생략 (12.5 → "12.5"), 없으면 '-'
    function fmtRate(value) {
        if (value == null) return '-';
        return String(Math.round(value * 100) / 100);
    }

    /* ── 도핑 소모량 ── */

    // 유챔 입력값 → 코인 소모량 (자리마다 레벨, BcData.CHAMP_COIN)
    function champCoin(value) {
        return String(value || '').split('').reduce((sum, d) => sum + (BcData.CHAMP_COIN[d] || 0), 0);
    }

    // 행 목록의 도핑 소모량 → { spread, collector, seiram: 체크한 보스 수, champ: 유챔 쓴 보스 수, coin: 유챔 코인 }
    function buffUse(profile, rows) {
        return rows.reduce((u, row) => {
            const buff = rowConfOf(profile, row).buff;
            BcData.BUFFS.forEach((f) => {
                if (f.kind === 'champ') {
                    if (buff.champ) u.champ += 1;
                    u.coin += champCoin(buff.champ);
                } else if (buff[f.id]) {
                    u[f.id] += 1;
                }
            });
            return u;
        }, { spread: 0, collector: 0, seiram: 0, champ: 0, coin: 0 });
    }

    // 보스 스케줄 도핑 소모량 표: 월간(주간 × 4 + 월간 보스) · 주간 · 이번주 사용량(클리어 주간) · 예약 사용량(미클리어 주간)
    //  → [{ label, title, use }]  (use = buffUse 결과)
    function buffUsage(profile, rows) {
        const weeklyRows = rows.filter((r) => !r.monthly);
        const weekly = buffUse(profile, weeklyRows);
        const monthlyOnly = buffUse(profile, rows.filter((r) => r.monthly));
        const monthly = Object.fromEntries(Object.keys(weekly).map((k) => [k, weekly[k] * 4 + monthlyOnly[k]]));
        return [
            { label: '월간', title: '주간 보스 소모량 × 4 + 월간 보스 소모량', use: monthly },
            { label: '주간', title: '주간 보스 소모량', use: weekly },
            { label: '이번주 사용량', title: '클리어한 주간 보스 소모량', use: buffUse(profile, weeklyRows.filter((r) => r.done)) },
            { label: '예약 사용량', title: '클리어하지 않은 주간 보스 소모량', use: buffUse(profile, weeklyRows.filter((r) => !r.done)) },
        ];
    }

    // 소수 둘째 자리까지 항상 (10.2 → "10.20"), 없으면 '-'
    function fmtRate2(rate) {
        return Number.isFinite(rate) ? rate.toFixed(2) : '-';
    }

    window.BcEstimate = Object.freeze({
        csvRateOf, rowConfOf, myKeyOf, rowEstimate, groupTime, stats, formatTime, fmtRate, fmtRate2,
        champCoin, buffUse, buffUsage,
    });
})();
