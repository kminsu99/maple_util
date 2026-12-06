/* ── 보스 체크: 넥슨 API 보스 스케줄 · 클리어 ──
 * API 키 · 호출은 스케줄러(scheduler/index.html)와 공용 (js/api_key.js, js/nexon_api.js, js/scheduler_state.js)
 *  - 캐릭 찾기: 계정 캐릭터 목록에서 프로파일 이름(또는 처음 불러온 이름)과 같은 캐릭 → ocid 저장
 *  - 인게임 스케줄러에 등록된 월간 · 주간 보스 = 보스 스케줄, complete_flag = 클리어
 *  - API 호출은 [갱신] 버튼, 또는 페이지 진입 때 마지막 갱신으로부터 5분이 지났으면 자동 (api_sync.js, 5분 안이면 저장된 응답만: showCache)
 *  - 갱신하면 스케줄러 등록 캐릭터 응답도 같이 갱신 (ApiSync.syncBoard), 끝나면 갱신 시각 기록 (ApiSync.stamp)
 *  - 응답은 BcStore API 캐시에 저장, 키가 없거나 호출이 실패하면 저장된 응답으로 표시
 * 의존: api_key.js, nexon_api.js, scheduler_state.js, api_sync.js, boss_check/bc_data.js, bc_boss_key.js, bc_store.js
 *
 * const live = BcLive.create({ profiles: () => state.profiles, onUpdate: render, onDone: saveState });
 */
(function () {
    'use strict';

    const { CYCLES } = BcData;
    const K = BcBossKey;

    // 보스 스케줄에 쓰는 필드만 저장 (스케줄러 페이지 갱신과 공용)
    const { slimBoss } = ApiSync;

    function create(opts) {
        // { [프로파일 이름]: { status: loading | ok | error | nokey, msg, bosses, at, stale? } }
        const live = {};
        const cache = BcStore.loadApiCache();
        let loading = false;

        const saveCache = () => BcStore.saveApiCache(cache);

        // 저장된 응답이 있으면 그것으로 표시 (stale = 실패 이유), 없으면 fail 그대로
        function useCache(p, fail) {
            const c = cache[p.name];
            live[p.name] = c && Array.isArray(c.bosses)
                ? { status: 'ok', bosses: c.bosses, at: c.at, stale: fail.msg || '' }
                : fail;
        }

        const fail = (status, msg) => ({ status, msg, bosses: [] });

        // got: 이번 갱신에서 불러온 응답 (ocid → 응답, 스케줄러 갱신에 다시 씀)
        async function loadProfile(p, getChars, got) {
            live[p.name] = { status: 'loading', bosses: [] };
            try {
                if (!p.ocid) {
                    const c = (await getChars()).find((x) => x.character_name === p.name || x.character_name === p.csvName);
                    if (!c) {
                        useCache(p, fail('error', '계정에서 같은 이름의 캐릭터를 찾지 못했습니다'));
                        return;
                    }
                    p.ocid = c.ocid;
                }
                const data = await SchedulerState.fetch(p.ocid);
                got.set(p.ocid, data);
                if (Number(data.character_level)) p.level = Number(data.character_level);
                const bosses = (data.boss_contents || []).map(slimBoss);
                const at = Date.now();
                live[p.name] = { status: 'ok', bosses, at };
                cache[p.name] = { bosses, level: p.level, at };
                saveCache();
            } catch (e) {
                if (e && e.status === 400) p.ocid = null; // 잘못된 ocid → 다음에 다시 찾기
                useCache(p, fail('error', (e && e.message) || '불러오지 못했습니다'));
            }
        }

        // API 호출 없이 저장된 응답만 표시 (없으면 idle = [갱신] 안내), 조회 결과가 있는 프로파일은 그대로
        function showCache() {
            Object.values(opts.profiles()).forEach((p) => {
                if (live[p.name]) return;
                const c = cache[p.name];
                live[p.name] = c && Array.isArray(c.bosses)
                    ? { status: 'ok', bosses: c.bosses, at: c.at }
                    : fail('idle', '');
            });
        }

        // 모든 프로파일 조회 (순서대로, 끝날 때마다 onUpdate) → 스케줄러 등록 캐릭터도 갱신, 끝나면 onDone (ocid · 레벨 저장)
        //  프로파일이 없어도 스케줄러 쪽은 갱신
        async function loadAll() {
            const profiles = Object.values(opts.profiles());
            if (loading) return;
            if (!ApiKey.has()) {
                profiles.forEach((p) => useCache(p, fail('nokey', 'API 키 없음')));
                opts.onUpdate();
                return;
            }
            loading = true;
            profiles.forEach((p) => { live[p.name] = { status: 'loading', bosses: [] }; });
            opts.onUpdate();
            let chars = null;
            const getChars = async () => (chars = chars || await NexonApi.characterList());
            const got = new Map();
            try {
                for (const p of profiles) {
                    await loadProfile(p, getChars, got);
                    opts.onUpdate();
                }
                try {
                    await ApiSync.syncBoard(got);
                } catch (e) { }
                ApiSync.stamp();
            } finally {
                loading = false;
                opts.onDone();
            }
        }

        // 기본 순서: 월간 → 주간 (보스컷 배율 낮은 순, 배율 없으면 뒤, 같으면 BOSS_ORDER → 인게임 스케줄러 순서)
        //  idx = 기본 순서 번호 (profile.order의 필드 값)
        function baseRows(profile, bosses) {
            const rateOf = (r) => {
                const b = r.csvKey && profile.bosses[r.csvKey];
                return b && Number.isFinite(b.csvRate) ? b.csvRate : Infinity;
            };
            return bosses
                .filter((b) => CYCLES.includes(b.cycle) && SchedulerState.flag(b.registration_flag))
                .map((b) => {
                    const csvKey = K.cutKeyOf(profile.bosses, b);
                    return {
                        rowKey: csvKey || `api:${K.nameKey(b.content_name)}|${K.diffKey(b.difficulty)}`,
                        csvKey,
                        name: b.content_name,
                        difficulty: b.difficulty,
                        monthly: b.cycle === 'bossMonthly',
                        done: SchedulerState.flag(b.complete_flag),
                        listNo: Number(b.list_order_no) || 0,
                    };
                })
                .sort((a, b) => Number(b.monthly) - Number(a.monthly)
                    || (rateOf(a) - rateOf(b) || 0)
                    || K.orderIndex(a.name) - K.orderIndex(b.name)
                    || a.listNo - b.listNo)
                .map((r, idx) => Object.assign(r, { idx }));
        }

        // 보스 스케줄 행 목록: profile.order 순서, 단 월간은 미클리어면 맨 위 · 클리어면 맨 아래 (고정)
        function rows(profile) {
            const info = live[profile.name];
            if (!info || info.status !== 'ok') return [];
            const order = BcStore.orderIndices(profile.order);
            const pos = (r) => (r.idx < order.length ? order.indexOf(r.idx) : r.idx);
            const list = baseRows(profile, info.bosses).sort((a, b) => pos(a) - pos(b));
            const top = list.filter((r) => r.monthly && !r.done);
            const bottom = list.filter((r) => r.monthly && r.done);
            return top.concat(list.filter((r) => !r.monthly), bottom);
        }

        // 프로파일 이름 변경 · 삭제 · 전체 교체(백업 불러오기)에 맞춰 조회 결과 · 저장된 응답 정리
        function rename(old, next) {
            live[next] = live[old];
            delete live[old];
            if (cache[old]) {
                cache[next] = cache[old];
                delete cache[old];
                saveCache();
            }
        }

        function remove(name) {
            delete live[name];
            if (cache[name]) {
                delete cache[name];
                saveCache();
            }
        }

        function clear() {
            Object.keys(live).forEach((k) => delete live[k]);
        }

        return {
            info: (name) => live[name],
            rows,
            loadAll,
            showCache,
            rename,
            remove,
            clear,
            isLoading: () => loading,
        };
    }

    window.BcLive = Object.freeze({ create });
})();
