/* ── API 갱신 공용: 스케줄러 · 보스 스케줄 같이 갱신 + 마지막 갱신 시각 ──
 * 어느 페이지에서 갱신하든 두 페이지의 저장된 응답을 함께 갱신한다
 *  - 스케줄러(index.html): 등록 캐릭터를 불러온 뒤 syncBoss(got) → 보스 스케줄 프로파일 응답(boss_check_api)도 갱신
 *  - 보스 스케줄(boss/): 프로파일을 불러온 뒤 syncBoard(got) → 스케줄러 등록 캐릭터 응답(board_api_cache)도 갱신
 *  - got: 이번 갱신에서 이미 불러온 응답 Map(ocid → 응답) → 같은 캐릭터는 한 번만 호출
 *  - 실패한 캐릭터는 저장된 응답을 그대로 둠 (그 페이지에 들어가면 저장된 응답으로 표시)
 * 페이지 진입 자동 갱신: API 키가 있고 마지막 갱신(stamp)으로부터 5분이 지났을 때만 (shouldAuto)
 *  - 5분 안이면 저장된 응답만 표시, [갱신] 버튼으로만 다시 불러옴
 * 저장: Store 'api_refresh_at' = 마지막 갱신이 끝난 시각(ms)
 * 의존: store.js, api_key.js, nexon_api.js, scheduler_state.js
 */
(function () {
    'use strict';

    const STAMP_KEY = 'api_refresh_at';
    const FRESH_MS = 5 * 60 * 1000;
    // 다른 모듈의 저장 이름 (그쪽과 같은 값이어야 함)
    const REG_KEY = 'registered_ocids';     // characters.js: 등록 캐릭터 ocid 목록
    const BOARD_CACHE = 'board_api_cache';  // schedule_board.js: { at, fails, data: { ocid: 응답 } }
    const BOSS_STATE = 'boss_check';        // bc_store.js: { profiles: { [이름]: { ocid, csvName, level, … } } }
    const BOSS_CACHE = 'boss_check_api';    // bc_store.js: { [프로파일 이름]: { bosses, level, at } }

    const isObject = (v) => !!v && typeof v === 'object';

    function lastAt() {
        const t = Number(Store.load(STAMP_KEY, 0));
        return t > 0 ? t : 0;
    }

    function stamp() {
        Store.save(STAMP_KEY, Date.now());
    }

    function isFresh() {
        const t = lastAt();
        return t > 0 && Date.now() - t < FRESH_MS;
    }

    // 페이지 진입 때 자동 갱신할지
    function shouldAuto() {
        return ApiKey.has() && !isFresh();
    }

    // 보스 스케줄에 쓰는 필드만 저장
    function slimBoss(b) {
        return {
            content_name: b.content_name,
            difficulty: b.difficulty,
            cycle: b.cycle,
            registration_flag: b.registration_flag,
            complete_flag: b.complete_flag,
            list_order_no: b.list_order_no,
        };
    }

    async function fetchOnce(got, ocid) {
        if (!got.has(ocid)) got.set(ocid, await SchedulerState.fetch(ocid));
        return got.get(ocid);
    }

    // 스케줄러 등록 캐릭터 응답 갱신 (보스 스케줄 페이지에서 호출)
    async function syncBoard(got) {
        const saved = Store.load(REG_KEY, []);
        const ids = Array.isArray(saved) ? saved : [];
        const c = Store.load(BOARD_CACHE, null);
        const cache = isObject(c) && isObject(c.data) ? c : { at: 0, fails: 0, data: {} };
        let fails = 0;
        for (const id of ids) {
            try {
                cache.data[id] = await fetchOnce(got, id);
            } catch (e) {
                fails += 1;
            }
        }
        // 등록 해제된 캐릭터 응답은 지움 (schedule_board.js와 같음)
        Object.keys(cache.data).forEach((id) => { if (!ids.includes(id)) delete cache.data[id]; });
        cache.at = Date.now();
        cache.fails = fails;
        Store.save(BOARD_CACHE, cache);
    }

    // 보스 스케줄 프로파일 응답 갱신 (스케줄러 페이지에서 호출)
    //  ocid가 없는 프로파일은 계정 캐릭터 목록에서 같은 이름을 찾아 저장 (bc_live.js와 같음), 레벨도 저장
    async function syncBoss(got) {
        const state = Store.load(BOSS_STATE, null);
        const profiles = isObject(state) && isObject(state.profiles) ? state.profiles : {};
        const names = Object.keys(profiles).filter((n) => isObject(profiles[n]));
        if (!names.length) return;
        const c = Store.load(BOSS_CACHE, {});
        const cache = isObject(c) ? c : {};
        let chars = null;
        let changed = false;
        for (const name of names) {
            const p = profiles[name];
            try {
                if (!p.ocid) {
                    chars = chars || await NexonApi.characterList();
                    const found = chars.find((x) => x.character_name === name || x.character_name === (p.csvName || name));
                    if (!found) continue;
                    p.ocid = found.ocid;
                    changed = true;
                }
                const data = await fetchOnce(got, p.ocid);
                const level = Number(data.character_level);
                if (level) {
                    p.level = level;
                    changed = true;
                }
                cache[name] = { bosses: (data.boss_contents || []).map(slimBoss), level: Number.isFinite(p.level) ? p.level : null, at: Date.now() };
            } catch (e) {
                if (e && e.status === 400) {
                    p.ocid = null; // 잘못된 ocid → 다음에 다시 찾기
                    changed = true;
                }
            }
        }
        Store.save(BOSS_CACHE, cache);
        if (changed) Store.save(BOSS_STATE, state);
    }

    // 스케줄러 등록 캐릭터 (등록 순서): [{ ocid, name, world, level, job }]
    //  저장된 응답(board_api_cache)에서 읽음, 응답이 아직 없는 캐릭터는 뺌 (API 호출 없음)
    function registeredChars() {
        const saved = Store.load(REG_KEY, []);
        const ids = Array.isArray(saved) ? saved : [];
        const c = Store.load(BOARD_CACHE, null);
        const data = isObject(c) && isObject(c.data) ? c.data : {};
        return ids
            .filter((id) => isObject(data[id]) && data[id].character_name)
            .map((id) => ({
                ocid: id,
                name: data[id].character_name,
                world: data[id].world_name || '',
                level: Number(data[id].character_level) || null,
                job: data[id].character_class || '',
            }));
    }

    window.ApiSync = Object.freeze({ lastAt, stamp, isFresh, shouldAuto, slimBoss, syncBoard, syncBoss, registeredChars });
})();
