/* ── 체크리스트: 그리드 배치 계산 (화면과 무관한 순수 계산) ──
 * 카드 위치 { x, y, w, h }는 칸 단위 (x: 0 ~ COLS-1, y: 0부터 아래로)
 * 카드끼리 겹치지 않는다: 옮긴 카드가 자리를 차지하고, 겹치는 카드는 아래로 밀린다.
 * 빈칸은 자동으로 메우지 않는다 (사용자가 비워 둔 자리 유지).
 */
(function () {
    const COLS = 12;
    const MIN_W = 3;
    const MIN_H = 4;
    const MAX_H = 40;
    const MAX_Y = 500;

    const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

    function int(v, fallback) {
        const n = Math.round(Number(v));
        return Number.isFinite(n) ? n : fallback;
    }

    // 크기 · 위치를 그리드 안으로 맞춤
    function fit(r) {
        const w = clamp(int(r.w, 4), MIN_W, COLS);
        const h = clamp(int(r.h, 7), MIN_H, MAX_H);
        return { x: clamp(int(r.x, 0), 0, COLS - w), y: clamp(int(r.y, 0), 0, MAX_Y), w, h };
    }

    function overlaps(a, b) {
        return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    }

    const byPosition = (a, b) => a.y - b.y || a.x - b.x;

    // cards 중 id 카드를 rect로 옮긴 뒤의 전체 위치 { [id]: rect } (cards는 바꾸지 않음)
    // id가 없으면 겹친 카드만 정리
    function place(cards, id, rect) {
        const placed = [];
        const out = {};
        const put = (cardId, r) => {
            for (let hit; (hit = placed.find((p) => overlaps(p, r)));) r.y = hit.y + hit.h;
            placed.push(r);
            out[cardId] = r;
        };
        if (id) put(id, fit(rect));
        cards.filter((c) => c.id !== id).sort(byPosition).forEach((c) => put(c.id, fit(c)));
        return out;
    }

    // w × h 카드가 들어갈 첫 빈자리 (위 → 아래, 왼쪽 → 오른쪽)
    function freeSlot(cards, w, h) {
        for (let y = 0; ; y++) {
            for (let x = 0; x <= COLS - w; x++) {
                const r = { x, y, w, h };
                if (!cards.some((c) => overlaps(c, r))) return r;
            }
        }
    }

    window.ClLayout = { COLS, fit, overlaps, byPosition, place, freeSlot };
})();
